import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pool, initDb, hashPassword, verifyPassword, audit } from './db.js';
import { createLoginRateLimiter, isCrossOriginMutation, loginRateLimitKey } from './security.js';
import { canManageOrganizationRole } from './access-control.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4088);
const SESSION_SECRET = process.env.SESSION_SECRET || '';
if (SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
const loginRateLimiter = createLoginRateLimiter();
const enrollmentRateLimiter = createLoginRateLimiter({windowMs:15*60*1000,maxAttempts:8});
const heartbeatRateLimiter = createLoginRateLimiter({windowMs:60*1000,maxAttempts:20});

const GOOGLE_JWKS_URL='https://www.googleapis.com/oauth2/v3/certs';
let googleJwksCache={keys:[],expiresAt:0};
function googleRedirectUri(){
  const configured=process.env.GOOGLE_REDIRECT_URI;
  const value=configured || (process.env.PUBLIC_APP_URL ? new URL('/api/auth/google/callback',process.env.PUBLIC_APP_URL).toString() : '');
  if(!value) throw new Error('Google OAuth redirect URI is not configured');
  const parsed=new URL(value);
  if(process.env.NODE_ENV==='production' && parsed.protocol!=='https:') throw new Error('Google OAuth requires HTTPS in production');
  return parsed.toString();
}
function signedOAuthState(value){
  const payload=Buffer.from(JSON.stringify(value)).toString('base64url');
  const signature=crypto.createHmac('sha256',SESSION_SECRET).update(payload).digest('base64url');
  return payload+'.'+signature;
}
function readOAuthState(value){
  if(typeof value!=='string') return null;
  const [payload,signature,...extra]=value.split('.');
  if(!payload||!signature||extra.length) return null;
  const expected=crypto.createHmac('sha256',SESSION_SECRET).update(payload).digest('base64url');
  if(!safeEqual(signature,expected)) return null;
  try { const data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')); return data.exp>Date.now()?data:null; } catch { return null; }
}
function oauthStateCookie(provider,value,maxAge){
  if(!['google','github'].includes(provider)) throw new Error('Unsupported OAuth provider');
  return 'sg_'+provider+'_state='+encodeURIComponent(value)+'; HttpOnly; SameSite=Lax; Path=/api/auth/'+provider+'; Max-Age='+maxAge+(process.env.NODE_ENV==='production'?'; Secure':'');
}
async function googleJwks(forceRefresh=false){
  if(!forceRefresh && googleJwksCache.expiresAt>Date.now() && googleJwksCache.keys.length) return googleJwksCache.keys;
  const response=await fetch(GOOGLE_JWKS_URL,{signal:AbortSignal.timeout(5000)});
  if(!response.ok) throw new Error('Google signing keys unavailable');
  const data=await response.json();
  const cacheControl=response.headers.get('cache-control')||'';
  const maxAge=Number(cacheControl.match(/max-age=(\d+)/i)?.[1]||3600);
  googleJwksCache={keys:data.keys||[],expiresAt:Date.now()+Math.min(maxAge,86400)*1000};
  return googleJwksCache.keys;
}
async function verifyGoogleIdToken(idToken,expectedNonce){
  if(typeof idToken!=='string') throw new Error('Google identity token missing');
  const parts=idToken.split('.');
  if(parts.length!==3) throw new Error('Malformed Google identity token');
  let header,claims;
  try { header=JSON.parse(Buffer.from(parts[0],'base64url').toString('utf8')); claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8')); }
  catch { throw new Error('Malformed Google identity token'); }
  if(header.alg!=='RS256'||typeof header.kid!=='string') throw new Error('Unsupported Google identity token signature');
  let keys=await googleJwks(), jwk=keys.find(key=>key.kid===header.kid&&key.kty==='RSA'&&key.use==='sig');
  if(!jwk) { keys=await googleJwks(true); jwk=keys.find(key=>key.kid===header.kid&&key.kty==='RSA'&&key.use==='sig'); }
  if(!jwk) throw new Error('Unknown Google signing key');
  const publicKey=crypto.createPublicKey({key:jwk,format:'jwk'});
  const signed=Buffer.from(parts[0]+'.'+parts[1]);
  const signature=Buffer.from(parts[2],'base64url');
  if(!crypto.verify('RSA-SHA256',signed,publicKey,signature)) throw new Error('Invalid Google identity token signature');
  const audience=claims.aud;
  const audienceValid=Array.isArray(audience)?audience.includes(process.env.GOOGLE_CLIENT_ID):audience===process.env.GOOGLE_CLIENT_ID;
  if(!['accounts.google.com','https://accounts.google.com'].includes(claims.iss)||!audienceValid||(claims.azp&&claims.azp!==process.env.GOOGLE_CLIENT_ID)) throw new Error('Google identity token issuer or audience mismatch');
  const now=Math.floor(Date.now()/1000);
  if(!Number.isFinite(claims.exp)||claims.exp<=now||!Number.isFinite(claims.iat)||claims.iat>now+60||claims.iat<now-3600) throw new Error('Google identity token has expired or invalid timestamps');
  if(claims.nonce!==expectedNonce||typeof claims.sub!=='string'||!claims.sub||typeof claims.email!=='string'||claims.email.length>254||claims.email_verified!==true) throw new Error('Google account email is not verified or OAuth nonce is invalid');
  return {sub:claims.sub,email:claims.email.trim().toLowerCase()};
}
function redirectCustomer(res,query){
  const target=new URL('/customer/',process.env.PUBLIC_APP_URL||'https://localhost');
  for(const [key,value] of Object.entries(query)) if(value) target.searchParams.set(key,value);
  res.writeHead(302,{'location':target.toString(),'cache-control':'no-store'});
  res.end();
}
async function completeOAuthLogin(provider,identity,res,inviteToken=null){
  const client=await pool.connect();
  const session=crypto.randomBytes(32).toString('base64url');
  try {
    await client.query('BEGIN');
    let found=await client.query(`SELECT u.id,u.email,u.role FROM oauth_identities oi JOIN users u ON u.id=oi.user_id WHERE oi.provider=$1 AND oi.provider_user_id=$2 FOR UPDATE OF u`,[provider,identity.sub]);
    let user=found.rows[0];
    if(!user){
      const byEmail=await client.query('SELECT id,email,role,email_verified FROM users WHERE lower(email)=lower($1) FOR UPDATE',[identity.email]);
      if(byEmail.rowCount){
        const existing=byEmail.rows[0];
        if(!existing.email_verified||existing.role==='platform_admin') throw new Error('This email is already registered. Sign in with your existing credentials first.');
        user=existing;
      } else {
        const userId=crypto.randomUUID(), orgId=crypto.randomUUID();
        const unusablePassword=await hashPassword(crypto.randomBytes(48).toString('base64url'));
        await client.query("INSERT INTO users(id,email,password_hash,role,email_verified) VALUES($1,$2,$3,'member',true)",[userId,identity.email,unusablePassword]);
        const orgName=(identity.email.split('@')[0].slice(0,90)||'New')+"'s workspace";
        await client.query('INSERT INTO orgs(id,name,owner_id) VALUES($1,$2,$3)',[orgId,orgName,userId]);
        await client.query("INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,'owner')",[orgId,userId]);
        await client.query('INSERT INTO audit(org_id,actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5,$6)',[orgId,userId,'organization.created','organization',orgId,JSON.stringify({name:orgName,source:provider+'_oauth_registration'})]);
        user={id:userId,email:identity.email,role:'member'};
      }
      await client.query('INSERT INTO oauth_identities(provider,provider_user_id,user_id) VALUES($1,$2,$3)',[provider,identity.sub,user.id]);
    }
    await client.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'12 hours\')',[tokenHash(session),user.id]);
    await client.query('COMMIT');
  } catch(e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
  const cookies=[`sg_session=${encodeURIComponent(session)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${process.env.NODE_ENV==='production'?'; Secure':''}`,oauthStateCookie(provider,'',0)];
  const destination=new URL('/customer/',process.env.PUBLIC_APP_URL||'https://localhost');destination.searchParams.set(provider,'success');if(inviteToken)destination.searchParams.set('invite',inviteToken);
  res.writeHead(302,{'location':destination.toString(),'set-cookie':cookies,'cache-control':'no-store'});
  res.end();
}


const json = (res, status, data) => { res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}); res.end(JSON.stringify(data)); };
const parseCookies = s => Object.fromEntries((s || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf('='); return i < 0 ? null : [x.slice(0, i), decodeURIComponent(x.slice(i + 1))]; }).filter(Boolean));
async function body(req) {
  let raw=''; for await (const chunk of req) { raw+=chunk; if(raw.length>1_000_000) throw new Error('Request too large'); }
  return raw ? JSON.parse(raw) : {};
}
function tokenHash(t){ return crypto.createHash('sha256').update(t).digest('hex'); }
function safeEqual(a,b){ const x=Buffer.from(a||''); const y=Buffer.from(b||''); return x.length===y.length && crypto.timingSafeEqual(x,y); }
async function auth(req) {
  const token=parseCookies(req.headers.cookie).sg_session;
  if(!token) return null;
  const r=await pool.query(`SELECT u.id,u.email,u.role,u.email_verified FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.expires_at>now()`,[tokenHash(token)]);
  return r.rows[0]?.email_verified ? r.rows[0] : null;
}
async function orgAccess(user, orgId) {
  if(!user || !orgId) return false;
  if(user.role==='platform_admin') return true;
  const r=await pool.query('SELECT 1 FROM memberships WHERE org_id=$1 AND user_id=$2',[orgId,user.id]);
  return !!r.rowCount;
}
async function orgManageAccess(user, orgId) {
  if (!user || !orgId) return false;
  if (user.role === 'platform_admin') return true;
  const r = await pool.query(
    'SELECT role FROM memberships WHERE org_id=$1 AND user_id=$2',
    [orgId, user.id]
  );
  return !!r.rowCount && canManageOrganizationRole(r.rows[0].role);
}
async function getOrgIds(user) {
  if(user.role==='platform_admin') return (await pool.query('SELECT id FROM orgs ORDER BY created_at DESC')).rows.map(x=>x.id);
  return (await pool.query('SELECT org_id AS id FROM memberships WHERE user_id=$1',[user.id])).rows.map(x=>x.id);
}
function requireText(v,n=200){ if(typeof v!=='string'||!v.trim()||v.length>n) throw new Error('Invalid text field'); return v.trim(); }
function amount(v){ const n=Number(v); if(!Number.isFinite(n)||n<=0||n>1e9) throw new Error('Invalid amount'); return n; }
function staticFile(res, pathname) {
  const map={
    '/':'index.html',
    '/app.js':'app.js',
    '/style.css':'style.css',
    '/mockup/':'mockup/index.html',
    '/mockup/index.html':'mockup/index.html',
    '/mockup/app.js':'mockup/app.js',
    '/mockup/style.css':'mockup/style.css',
    '/customer/':'customer/index.html',
    '/customer/index.html':'customer/index.html',
    '/customer/app.js':'customer/app.js',
    '/customer/style.css':'customer/style.css'
  };
  const file=map[pathname]; if(!file) return false;
  const ext=path.extname(file); res.writeHead(200,{'content-type':ext==='.html'?'text/html; charset=utf-8':ext==='.js'?'text/javascript; charset=utf-8':'text/css; charset=utf-8','cache-control':'no-cache'});
  fs.createReadStream(path.join(__dirname,'../public',file)).pipe(res); return true;
}
async function route(req,res) {
  let m;
  const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);
  const p=url.pathname, method=req.method;
  if(method==='GET' && p==='/healthz') return json(res,200,{ok:true,service:'spendguard-cloud',mode:'demo'});
  if(method==='GET' && p==='/customer') { res.writeHead(308,{'location':'/customer/','cache-control':'no-store'}); return res.end(); }
  if(method==='GET' && staticFile(res,p)) return;

  if(method==='GET' && p==='/api/auth/google') {
    if(!process.env.GOOGLE_CLIENT_ID||!process.env.GOOGLE_CLIENT_SECRET||!process.env.PUBLIC_APP_URL) return redirectCustomer(res,{google_error:'unavailable'});
    let redirectUri;
    try { redirectUri=googleRedirectUri(); } catch { return redirectCustomer(res,{google_error:'configuration'}); }
    const state=crypto.randomBytes(32).toString('base64url'), nonce=crypto.randomBytes(32).toString('base64url');
    const codeVerifier=crypto.randomBytes(32).toString('base64url');
    const codeChallenge=crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const invite=url.searchParams.get('invite');
    const cookie=signedOAuthState({state,nonce,codeVerifier,invite:invite&&invite.length<=128?invite:null,exp:Date.now()+10*60*1000});
    const authorization=new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorization.searchParams.set('client_id',process.env.GOOGLE_CLIENT_ID);
    authorization.searchParams.set('redirect_uri',redirectUri);
    authorization.searchParams.set('response_type','code');
    authorization.searchParams.set('scope','openid email profile');
    authorization.searchParams.set('state',state);
    authorization.searchParams.set('nonce',nonce);
    authorization.searchParams.set('code_challenge',codeChallenge);
    authorization.searchParams.set('code_challenge_method','S256');
    authorization.searchParams.set('prompt','select_account');
    res.writeHead(302,{'location':authorization.toString(),'set-cookie':oauthStateCookie('google',cookie,600),'cache-control':'no-store'});return res.end();
  }
  if(method==='GET' && p==='/api/auth/google/callback') {
    const stateCookie=parseCookies(req.headers.cookie).sg_google_state;
    const stateData=readOAuthState(stateCookie);
    const clearState=oauthStateCookie('google','',0);
    const callbackState=url.searchParams.get('state');
    if(!stateData||!callbackState||!safeEqual(stateData.state,callbackState)||url.searchParams.has('error')) {
      res.setHeader('set-cookie',clearState);return redirectCustomer(res,{google_error:'cancelled'});
    }
    try {
      if(!process.env.GOOGLE_CLIENT_ID||!process.env.GOOGLE_CLIENT_SECRET) throw new Error('Google OAuth is not configured');
      const code=url.searchParams.get('code');if(!code||code.length>4096) throw new Error('Authorization code missing');
      const redirectUri=googleRedirectUri();
      const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:process.env.GOOGLE_CLIENT_ID,client_secret:process.env.GOOGLE_CLIENT_SECRET,redirect_uri:redirectUri,grant_type:'authorization_code',code_verifier:stateData.codeVerifier}),signal:AbortSignal.timeout(10000)});
      if(!tokenResponse.ok) throw new Error('Google token exchange failed');
      const tokenData=await tokenResponse.json();
      const identity=await verifyGoogleIdToken(tokenData.id_token,stateData.nonce);
      const inviteToken=typeof stateData.invite==='string'&&stateData.invite.length<=128?stateData.invite:null;
      await completeOAuthLogin('google',identity,res,inviteToken);
      return;
    } catch(error) {
      console.error('Google OAuth callback failed:',error.message);
      res.setHeader('set-cookie',clearState);
      return redirectCustomer(res,{google_error:'failed'});
    }
  }
  if(method==='GET' && p==='/api/auth/github') {
    if(!process.env.GITHUB_CLIENT_ID||!process.env.GITHUB_CLIENT_SECRET||!process.env.PUBLIC_APP_URL) return redirectCustomer(res,{github_error:'unavailable'});
    let redirectUri;
    try {
      const configured=process.env.GITHUB_REDIRECT_URI;
      redirectUri=configured || new URL('/api/auth/github/callback',process.env.PUBLIC_APP_URL).toString();
      const parsed=new URL(redirectUri);
      if(process.env.NODE_ENV==='production'&&parsed.protocol!=='https:') throw new Error('GitHub OAuth requires HTTPS in production');
      redirectUri=parsed.toString();
    } catch { return redirectCustomer(res,{github_error:'configuration'}); }
    const state=crypto.randomBytes(32).toString('base64url');
    const codeVerifier=crypto.randomBytes(48).toString('base64url');
    const codeChallenge=crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const invite=url.searchParams.get('invite');
    const cookie=signedOAuthState({state,codeVerifier,invite:invite&&invite.length<=128?invite:null,exp:Date.now()+10*60*1000});
    const authorization=new URL('https://github.com/login/oauth/authorize');
    authorization.searchParams.set('client_id',process.env.GITHUB_CLIENT_ID);
    authorization.searchParams.set('redirect_uri',redirectUri);
    authorization.searchParams.set('scope','read:user user:email');
    authorization.searchParams.set('state',state);
    authorization.searchParams.set('code_challenge',codeChallenge);
    authorization.searchParams.set('code_challenge_method','S256');
    res.writeHead(302,{'location':authorization.toString(),'set-cookie':oauthStateCookie('github',cookie,600),'cache-control':'no-store'});return res.end();
  }
  if(method==='GET' && p==='/api/auth/github/callback') {
    const stateCookie=parseCookies(req.headers.cookie).sg_github_state;
    const stateData=readOAuthState(stateCookie);
    const clearState=oauthStateCookie('github','',0);
    const callbackState=url.searchParams.get('state');
    if(!stateData||!callbackState||!safeEqual(stateData.state,callbackState)||url.searchParams.has('error')) {
      res.setHeader('set-cookie',clearState);return redirectCustomer(res,{github_error:'cancelled'});
    }
    try {
      if(!process.env.GITHUB_CLIENT_ID||!process.env.GITHUB_CLIENT_SECRET) throw new Error('GitHub OAuth is not configured');
      const code=url.searchParams.get('code');if(!code||code.length>4096) throw new Error('Authorization code missing');
      const configured=process.env.GITHUB_REDIRECT_URI;
      const redirectUri=configured || new URL('/api/auth/github/callback',process.env.PUBLIC_APP_URL).toString();
      const tokenResponse=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{accept:'application/json','content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code,client_id:process.env.GITHUB_CLIENT_ID,client_secret:process.env.GITHUB_CLIENT_SECRET,redirect_uri:redirectUri,code_verifier:stateData.codeVerifier}),signal:AbortSignal.timeout(10000)});
      if(!tokenResponse.ok) throw new Error('GitHub token exchange failed');
      const tokenData=await tokenResponse.json();
      if(typeof tokenData.access_token!=='string'||!tokenData.access_token) throw new Error('GitHub access token missing');
      const headers={accept:'application/vnd.github+json',authorization:'Bearer '+tokenData.access_token,'x-github-api-version':'2022-11-28','user-agent':'SpendGuard-Cloud'};
      const [profileResponse,emailsResponse]=await Promise.all([
        fetch('https://api.github.com/user',{headers,signal:AbortSignal.timeout(10000)}),
        fetch('https://api.github.com/user/emails',{headers,signal:AbortSignal.timeout(10000)})
      ]);
      if(!profileResponse.ok||!emailsResponse.ok) throw new Error('GitHub account details unavailable');
      const profile=await profileResponse.json(),emails=await emailsResponse.json();
      const primary=Array.isArray(emails)?emails.find(item=>item.primary===true&&item.verified===true):null;
      const email=typeof primary?.email==='string'?primary.email.trim().toLowerCase():'';
      if(!Number.isSafeInteger(profile.id)||profile.id<=0||!email||email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('GitHub account has no verified primary email');
      const inviteToken=typeof stateData.invite==='string'&&stateData.invite.length<=128?stateData.invite:null;
      await completeOAuthLogin('github',{sub:String(profile.id),email},res,inviteToken);
      return;
    } catch(error) {
      console.error('GitHub OAuth callback failed:',error.message);
      res.setHeader('set-cookie',clearState);
      return redirectCustomer(res,{github_error:'failed'});
    }
  }
  if(method==='POST' && p==='/api/auth/register') {
    const b=await body(req), email=requireText(b.email,254).toLowerCase();
    const password=String(b.password||''), organizationName=requireText(b.organization_name,120);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res,400,{error:'A valid email address is required'});
    if(password.length<12 || password.length>256) return json(res,400,{error:'Password must be between 12 and 256 characters'});
    if(!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL || !process.env.PUBLIC_APP_URL) return json(res,503,{error:'Email verification is not configured. Registration is temporarily unavailable.'});
    const existing=await pool.query('SELECT 1 FROM users WHERE email=$1',[email]);
    if(existing.rowCount) return json(res,409,{error:'An account with this email already exists. Please sign in.'});
    const userId=crypto.randomUUID(), token=crypto.randomBytes(32).toString('base64url');
    const passwordHash=await hashPassword(password), client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("INSERT INTO users(id,email,password_hash,role,email_verified) VALUES($1,$2,$3,'member',false)",[userId,email,passwordHash]);
      await client.query('INSERT INTO email_verification_tokens(token_hash,user_id,organization_name,expires_at) VALUES($1,$2,$3,now()+interval \'30 minutes\')',[tokenHash(token),userId,organizationName]);
      await client.query('COMMIT');
    } catch(e) { await client.query('ROLLBACK'); if(e.code==='23505') return json(res,409,{error:'An account with this email already exists. Please sign in.'}); throw e; }
    finally { client.release(); }
    const verifyUrl=new URL('/customer/',process.env.PUBLIC_APP_URL); verifyUrl.searchParams.set('verify',token);
    try {
      const mail=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[email],subject:'Verify your SpendGuard email',html:`<p>Confirm your email to finish creating your SpendGuard workspace.</p><p><a href="${verifyUrl.toString()}">Verify email</a></p><p>This link expires in 30 minutes. If you did not request this, ignore this message.</p>`,text:`Verify your SpendGuard email: ${verifyUrl.toString()}\nThis link expires in 30 minutes.`})});
      if(!mail.ok) throw new Error('Email provider rejected verification message');
    } catch(e) { await pool.query('DELETE FROM users WHERE id=$1 AND email_verified=false',[userId]); console.error('Verification email delivery failed'); return json(res,503,{error:'We could not send the verification email. Please try again later.'}); }
    return json(res,202,{ok:true,verification_required:true,message:'Check your email for a verification link. It expires in 30 minutes.'});
  }
  if(method==='POST' && p==='/api/auth/verify-email') {
    const b=await body(req), token=requireText(b.token,128), client=await pool.connect();
    try {
      await client.query('BEGIN');
      const found=await client.query(`SELECT t.user_id,t.organization_name,u.email FROM email_verification_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1 AND t.expires_at>now() AND u.email_verified=false FOR UPDATE OF t,u`,[tokenHash(token)]);
      if(!found.rowCount) { await client.query('ROLLBACK'); return json(res,400,{error:'Verification link is invalid or expired. Please register again.'}); }
      const item=found.rows[0], orgId=crypto.randomUUID(), session=crypto.randomBytes(32).toString('base64url');
      await client.query('UPDATE users SET email_verified=true WHERE id=$1',[item.user_id]);
      await client.query('INSERT INTO orgs(id,name,owner_id) VALUES($1,$2,$3)',[orgId,item.organization_name,item.user_id]);
      await client.query("INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,'owner')",[orgId,item.user_id]);
      await client.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'12 hours\')',[tokenHash(session),item.user_id]);
      await client.query('DELETE FROM email_verification_tokens WHERE user_id=$1',[item.user_id]);
      await client.query('INSERT INTO audit(org_id,actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5,$6)',[orgId,item.user_id,'organization.created','organization',orgId,JSON.stringify({name:item.organization_name,source:'verified_self_service_registration'})]);
      await client.query('COMMIT');
      res.writeHead(200,{'content-type':'application/json','set-cookie':`sg_session=${encodeURIComponent(session)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${process.env.NODE_ENV==='production'?'; Secure':''}`,'cache-control':'no-store'});
      return res.end(JSON.stringify({ok:true,user:{id:item.user_id,email:item.email},organization:{id:orgId,name:item.organization_name,role:'owner'}}));
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  if(method==='POST' && p==='/api/auth/login') {
    const b=await body(req), email=requireText(b.email,254).toLowerCase();
    const r=await pool.query('SELECT * FROM users WHERE email=$1',[email]);
    if(!r.rowCount || !(await verifyPassword(String(b.password||''),r.rows[0].password_hash))) return json(res,401,{error:'Invalid email or password'});
    if(!r.rows[0].email_verified) return json(res,403,{error:'Please verify your email before signing in.'});
    const token=crypto.randomBytes(32).toString('base64url');
    await pool.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,now()+interval \'12 hours\')',[tokenHash(token),r.rows[0].id]);
    res.writeHead(200,{'content-type':'application/json','set-cookie':`sg_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200${process.env.NODE_ENV==='production'?'; Secure':''}`,'cache-control':'no-store'});
    return res.end(JSON.stringify({ok:true}));
  }
  if(method==='POST' && p==='/api/auth/logout') {
    const t=parseCookies(req.headers.cookie).sg_session; if(t) await pool.query('DELETE FROM sessions WHERE token_hash=$1',[tokenHash(t)]);
    res.writeHead(200,{'content-type':'application/json','set-cookie':'sg_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'}); return res.end('{"ok":true}');
  }
  if(method==='POST' && p==='/api/agents/enroll') {
    const limited=enrollmentRateLimiter.consume(loginRateLimitKey(req));
    if(!limited.allowed) { res.setHeader('retry-after',String(limited.retryAfterSeconds)); return json(res,429,{error:'Too many enrollment attempts. Try again later.'}); }
    const authz=String(req.headers.authorization||''), enrollmentToken=authz.startsWith('Bearer ')?authz.slice(7):'';
    if(enrollmentToken.length<40||enrollmentToken.length>128) return json(res,401,{error:'Valid enrollment token required'});
    const client=await pool.connect(), gatewayToken=crypto.randomBytes(32).toString('base64url');
    try {
      await client.query('BEGIN');
      const found=await client.query(`SELECT t.agent_id,a.org_id,a.status FROM agent_enrollment_tokens t JOIN agents a ON a.id=t.agent_id WHERE t.token_hash=$1 AND t.used_at IS NULL AND t.expires_at>now() FOR UPDATE OF t,a`,[tokenHash(enrollmentToken)]);
      if(!found.rowCount||found.rows[0].status!=='active') { await client.query('ROLLBACK'); return json(res,401,{error:'Enrollment token is invalid, expired, or already used'}); }
      const agent=found.rows[0];
      await client.query('UPDATE agent_enrollment_tokens SET used_at=now() WHERE token_hash=$1',[tokenHash(enrollmentToken)]);
      await client.query('UPDATE agent_enrollment_tokens SET used_at=now() WHERE agent_id=$1 AND used_at IS NULL',[agent.agent_id]);
      await client.query('UPDATE agents SET gateway_token_hash=$2,last_seen_at=now(),runtime_status=$3 WHERE id=$1',[agent.agent_id,tokenHash(gatewayToken),'running']);
      await client.query('COMMIT');
      await audit(agent.org_id,null,'agent.enrolled','agent',agent.agent_id,{source:'one_time_enrollment'});
      return json(res,201,{agent_id:agent.agent_id,token:gatewayToken,heartbeat_interval_seconds:60,warning:'Credential shown once. Store it only on the agent host; never place it in browser code or logs.'});
    } catch(e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }
  if(method==='POST' && p==='/api/agents/heartbeat') {
    const authz=String(req.headers.authorization||''), token=authz.startsWith('Bearer ')?authz.slice(7):'';
    if(token.length<40||token.length>128) return json(res,401,{error:'Agent credential required'});
    const found=await pool.query('SELECT id,status FROM agents WHERE gateway_token_hash=$1',[tokenHash(token)]);
    if(!found.rowCount) return json(res,401,{error:'Invalid agent credential'});
    const agent=found.rows[0];
    if(agent.status!=='active') return json(res,403,{error:'Agent is disabled'});
    const limited=heartbeatRateLimiter.consume(agent.id);
    if(!limited.allowed) { res.setHeader('retry-after',String(limited.retryAfterSeconds)); return json(res,429,{error:'Heartbeat rate limit exceeded'}); }
    const report=await body(req);
    if(report.version!==undefined&&(typeof report.version!=='string'||report.version.length>64)) return json(res,400,{error:'Invalid agent version'});
    const runtime=report.runtime_status===undefined?'running':report.runtime_status;
    if(!['running','degraded'].includes(runtime)) return json(res,400,{error:'Invalid runtime status'});
    await pool.query('UPDATE agents SET last_seen_at=now(),reported_version=$2,runtime_status=$3 WHERE id=$1',[agent.id,report.version||null,runtime]);
    return json(res,200,{ok:true,agent_id:agent.id,server_time:new Date().toISOString()});
  }
  if(method==='POST' && p==='/api/gateway/events') {
    const raw=await body(req);
    const authz=String(req.headers.authorization||'');
    const token=authz.startsWith('Bearer ')?authz.slice(7):'';
    if(token.length<40) return json(res,401,{error:'Gateway authentication required'});
    const tokenDigest=tokenHash(token);
    const agentResult=await pool.query(`SELECT id,org_id,status FROM agents WHERE gateway_token_hash=$1`,[tokenDigest]);
    if(!agentResult.rowCount) return json(res,401,{error:'Invalid gateway credential'});
    const agent=agentResult.rows[0];
    if(agent.status!=='active') return json(res,403,{error:'Agent is disabled'});
    if(typeof raw.stream!=='string'||raw.stream.length>128||!Number.isSafeInteger(raw.after)||raw.after<0||!Array.isArray(raw.events)||raw.events.length<1||raw.events.length>100)
      return json(res,400,{error:'Invalid financial outbox batch'});
    const canonical=JSON.stringify([raw.stream,raw.after,raw.events]);
    const digest=crypto.createHash('sha256').update(canonical).digest('hex');
    if(!safeEqual(String(raw.digest||''),digest)) return json(res,400,{error:'Outbox digest mismatch'});
    let previous=raw.after;
    for(const event of raw.events) {
      if(!Number.isSafeInteger(event.seq)||event.seq!==previous+1||typeof event.event!=='string'||event.event.length>128||typeof event.payload!=='string'||event.payload.length>65536)
        return json(res,400,{error:'Invalid outbox event'});
      try { JSON.parse(event.payload); } catch { return json(res,400,{error:'Invalid event payload'}); }
      previous=event.seq;
    }
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      if(raw.after===0) await client.query('INSERT INTO gateway_stream_cursors(agent_id,stream_id,acknowledged_seq) VALUES($1,$2,0) ON CONFLICT(agent_id,stream_id) DO NOTHING',[agent.id,raw.stream]);
      const cursor=await client.query('SELECT acknowledged_seq FROM gateway_stream_cursors WHERE agent_id=$1 AND stream_id=$2 FOR UPDATE',[agent.id,raw.stream]);
      if(!cursor.rowCount) throw new Error('Outbox stream must begin at sequence zero');
      const priorBatch=await client.query('SELECT end_seq,digest FROM gateway_batches WHERE agent_id=$1 AND stream_id=$2 AND after_seq=$3',[agent.id,raw.stream,raw.after]);
      if(priorBatch.rowCount) {
        if(Number(priorBatch.rows[0].end_seq)!==raw.events.at(-1).seq||priorBatch.rows[0].digest!==raw.digest) throw new Error('Outbox batch replay conflict');
        await client.query('COMMIT');
        return json(res,200,{stream:raw.stream,digest:raw.digest,accepted:raw.events.length});
      }
      if(Number(cursor.rows[0].acknowledged_seq)!==raw.after) throw new Error('Outbox cursor is not the expected acknowledged prefix');
      for(const event of raw.events) {
        const key=`${raw.stream}:${event.seq}`;
        const payload={stream:raw.stream,seq:event.seq,source_event:event.event,source_payload:JSON.parse(event.payload)};
        await client.query(`INSERT INTO gateway_events(id,org_id,agent_id,event_key,event_type,payload,stream_id,sequence_no)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [crypto.randomUUID(),agent.org_id,agent.id,key,event.event,JSON.stringify(payload),raw.stream,event.seq]);
      }
      const endSeq=raw.events.at(-1).seq;
      await client.query('INSERT INTO gateway_batches(agent_id,stream_id,after_seq,end_seq,digest) VALUES($1,$2,$3,$4,$5)',[agent.id,raw.stream,raw.after,endSeq,raw.digest]);
      await client.query('UPDATE gateway_stream_cursors SET acknowledged_seq=$3 WHERE agent_id=$1 AND stream_id=$2',[agent.id,raw.stream,endSeq]);
      await client.query("UPDATE agents SET last_seen_at=now(),runtime_status='running' WHERE id=$1",[agent.id]);
      await client.query('COMMIT');
    } catch(e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
    return json(res,200,{stream:raw.stream,digest:raw.digest,accepted:raw.events.length});
  }

  const user=await auth(req);
  if(p.startsWith('/api/') && !user) return json(res,401,{error:'Authentication required'});
  if(method==='GET' && p==='/api/gateway/events') {
    const ids=await getOrgIds(user);
    const r=ids.length?await pool.query(`SELECT e.id,e.event_key,e.event_type,e.payload,e.received_at,a.name AS agent_name,o.name AS org_name
      FROM gateway_events e JOIN agents a ON a.id=e.agent_id JOIN orgs o ON o.id=e.org_id
      WHERE e.org_id=ANY($1::uuid[]) AND e.agent_id IS NOT NULL ORDER BY e.received_at DESC LIMIT 200`,[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='POST' && (m=p.match(/^\\/api\\/agents\\/([0-9a-f-]+)\\/enrollment-token$/))) {
    const id=m[1];
    const found=await pool.query('SELECT id,org_id,status FROM agents WHERE id=$1',[id]);
    if(!found.rowCount || !(await orgManageAccess(user,found.rows[0].org_id))) return json(res,404,{error:'Agent not found'});
    if(found.rows[0].status!=='active') return json(res,409,{error:'Enable the agent before enrolling it'});
    const token=crypto.randomBytes(32).toString('base64url'), expiresAt=new Date(Date.now()+15*60*1000).toISOString();
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE agent_enrollment_tokens SET used_at=now() WHERE agent_id=$1 AND used_at IS NULL',[id]);
      await client.query('INSERT INTO agent_enrollment_tokens(token_hash,agent_id,expires_at,created_by) VALUES($1,$2,$3,$4)',[tokenHash(token),id,expiresAt,user.id]);
      await client.query('COMMIT');
    } catch(e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
    await audit(found.rows[0].org_id,user.id,'agent.enrollment_token_created','agent',id,{expires_in_minutes:15});
    return json(res,201,{agent_id:id,enrollment_token:token,expires_at:expiresAt,warning:'Shown once. Use on the agent host; do not paste into support chats or browser code.'});
  }
  if(method==='POST' && (m=p.match(/^\/api\/agents\/([0-9a-f-]+)\/gateway-token$/))) {
    const id=m[1];
    const found=await pool.query('SELECT id,org_id FROM agents WHERE id=$1',[id]);
    if(!found.rowCount || !(await orgManageAccess(user,found.rows[0].org_id))) return json(res,404,{error:'Agent not found'});
    const token=crypto.randomBytes(32).toString('base64url');
    await pool.query('UPDATE agents SET gateway_token_hash=$2 WHERE id=$1',[id,tokenHash(token)]);
    await audit(found.rows[0].org_id,user.id,'agent.gateway_credential_rotated','agent',id,{});
    return json(res,201,{agent_id:id,token,warning:'Shown once. Store only on the agent host; never send it to the browser again.'});
  }
  if(method==='GET' && p==='/api/me') return json(res,200,{id:user.id,email:user.email,role:user.role});
  if(method==='GET' && p==='/api/orgs') {
    const ids=await getOrgIds(user);
    const r=ids.length?await pool.query('SELECT * FROM orgs WHERE id=ANY($1::uuid[]) ORDER BY created_at DESC',[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='POST' && p==='/api/orgs') {
    const b=await body(req), id=crypto.randomUUID(), name=requireText(b.name,120), limit=amount(b.monthly_limit||1000);
    await pool.query('BEGIN');
    try {
      await pool.query('INSERT INTO orgs(id,name,owner_id,monthly_limit) VALUES($1,$2,$3,$4)',[id,name,user.id,limit]);
      await pool.query('INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,\'owner\')',[id,user.id]);
      await audit(id,user.id,'organization.created','organization',id,{name});
      await pool.query('COMMIT');
    } catch(e){ await pool.query('ROLLBACK'); throw e; }
    return json(res,201,{id,name,monthly_limit:limit,status:'active'});
  }
  if(method==='PATCH' && (m=p.match(/^\/api\/orgs\/([0-9a-f-]+)$/))) {
    const id=m[1], b=await body(req);
    if(!(await orgManageAccess(user,id))) return json(res,404,{error:'Organization not found'});
    const limit=amount(b.monthly_limit);
    const updated=await pool.query(
      'UPDATE orgs SET monthly_limit=$2 WHERE id=$1 RETURNING id,name,status,monthly_limit',
      [id,limit]
    );
    await audit(id,user.id,'organization.budget_changed','organization',id,
      {monthly_limit:limit});
    return json(res,200,updated.rows[0]);
  }

  if(method==='POST' && (m=p.match(/^\/api\/orgs\/([0-9a-f-]+)\/invitations$/))) {
    const orgId=m[1], b=await body(req);
    if(!(await orgManageAccess(user,orgId))) return json(res,404,{error:'Organization not found'});
    const email=requireText(b.email,254).toLowerCase(), role=String(b.role||'viewer');
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res,400,{error:'A valid email address is required'});
    if(!['admin','finance','security','viewer'].includes(role)) return json(res,400,{error:'Invalid invitation role'});
    if(!process.env.RESEND_API_KEY || !process.env.RESEND_FROM_EMAIL || !process.env.PUBLIC_APP_URL) return json(res,503,{error:'Invitation email delivery is not configured.'});
    const token=crypto.randomBytes(32).toString('base64url'), id=crypto.randomUUID();
    const inviteUrl=new URL('/customer/',process.env.PUBLIC_APP_URL); inviteUrl.searchParams.set('invite',token);
    await pool.query(`INSERT INTO organization_invitations(id,org_id,email,role,token_hash,invited_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,now()+interval '7 days')`,[id,orgId,email,role,tokenHash(token),user.id]);
    try {
      const mail=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:`Bearer ${process.env.RESEND_API_KEY}`,'content-type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[email],subject:'You are invited to SpendGuard',html:`<p>You have been invited to join an organization in SpendGuard.</p><p><a href="${inviteUrl.toString()}">Accept invitation</a></p><p>This link expires in 7 days.</p>`,text:`Accept your SpendGuard invitation: ${inviteUrl.toString()}\nThis link expires in 7 days.`})});
      if(!mail.ok) throw new Error('Email provider rejected invitation');
    } catch(e) { await pool.query('DELETE FROM organization_invitations WHERE id=$1',[id]); console.error('Invitation email delivery failed'); return json(res,503,{error:'Invitation email could not be sent. No invitation was created.'}); }
    await audit(orgId,user.id,'organization.invitation_created','invitation',id,{email,role});
    return json(res,201,{id,email,role,expires_in_days:7,message:'Invitation email sent.'});
  }
  if(method==='POST' && p==='/api/invitations/accept') {
    const b=await body(req), token=requireText(b.token,128), client=await pool.connect();
    try {
      await client.query('BEGIN');
      const found=await client.query(`SELECT i.id,i.org_id,i.email,i.role,o.name AS org_name FROM organization_invitations i JOIN orgs o ON o.id=i.org_id WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.expires_at>now() FOR UPDATE OF i`,[tokenHash(token)]);
      if(!user.email_verified || !found.rowCount || found.rows[0].email.toLowerCase()!==user.email.toLowerCase()) { await client.query('ROLLBACK'); return json(res,400,{error:'Invitation is invalid, expired, already used, or belongs to another verified email'}); }
      const invite=found.rows[0];
      await client.query('INSERT INTO memberships(org_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(org_id,user_id) DO NOTHING',[invite.org_id,user.id,invite.role]);
      await client.query('UPDATE organization_invitations SET accepted_at=now(),accepted_by=$2 WHERE id=$1',[invite.id,user.id]);
      await client.query('INSERT INTO audit(org_id,actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5,$6)',[invite.org_id,user.id,'organization.invitation_accepted','invitation',invite.id,JSON.stringify({role:invite.role})]);
      await client.query('COMMIT');
      return json(res,200,{ok:true,organization:{id:invite.org_id,name:invite.org_name,role:invite.role}});
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  const orgId=url.searchParams.get('org_id') || (p.match(/^\/api\/orgs\/([^/]+)/)?.[1] ?? null);
  if(orgId && !(await orgAccess(user,orgId))) return json(res,403,{error:'Organization access denied'});
  if(method==='GET' && p==='/api/overview') {
    const ids=await getOrgIds(user);
    if(!ids.length) return json(res,200,{
      spend:0,reserved:0,agents:0,blocked:0,transactions:0,orgs:0,
      organization_budget:0,agent_budget:0,organization_used:0,
      gateway:{state:'no_events',total_events:0,events_24h:0,last_event_at:null},
      recent_events:[]
    });
    const [tx,ag,org,budgets,agentBudgets,gateway,events]=await Promise.all([
      pool.query(`SELECT
        COALESCE(SUM(amount) FILTER(WHERE status IN ('settled','signed')),0) spend,
        COALESCE(SUM(amount) FILTER(WHERE status='reserved'),0) reserved,
        COUNT(*) FILTER(WHERE status='blocked') blocked,
        COUNT(*) transactions
        FROM transactions WHERE org_id=ANY($1::uuid[])`,[ids]),
      pool.query(`SELECT COUNT(*) agents FROM agents
        WHERE org_id=ANY($1::uuid[]) AND status='active'`,[ids]),
      pool.query('SELECT COUNT(*) orgs FROM orgs WHERE id=ANY($1::uuid[])',[ids]),
      pool.query(`SELECT COALESCE(SUM(monthly_limit),0) budget
        FROM orgs WHERE id=ANY($1::uuid[])`,[ids]),
      pool.query(`SELECT COALESCE(SUM(monthly_limit),0) budget
        FROM agents WHERE org_id=ANY($1::uuid[])`,[ids]),
      pool.query(`SELECT COUNT(*) total_events,
        MAX(received_at) last_event_at,
        COUNT(*) FILTER(WHERE received_at >= now()-interval '24 hours') events_24h
        FROM gateway_events WHERE org_id=ANY($1::uuid[])`,[ids]),
      pool.query(`SELECT e.id,e.event_type,e.received_at,e.payload,
        a.name agent_name,o.name org_name
        FROM gateway_events e
        JOIN agents a ON a.id=e.agent_id
        JOIN orgs o ON o.id=e.org_id
        WHERE e.org_id=ANY($1::uuid[])
        ORDER BY e.received_at DESC LIMIT 8`,[ids])
    ]);
    const monthUsage=await pool.query(`SELECT
      COALESCE(SUM(amount) FILTER(WHERE status IN ('settled','signed','reserved')),0) used
      FROM transactions
      WHERE org_id=ANY($1::uuid[])
      AND created_at>=date_trunc('month',now())`,[ids]);
    const lastEvent=gateway.rows[0].last_event_at;
    const gatewayState=!lastEvent?'no_events':
      (Date.now()-new Date(lastEvent).getTime()<15*60*1000?'recent_activity':'stale');
    return json(res,200,{
      ...tx.rows[0],...ag.rows[0],...org.rows[0],
      organization_budget:budgets.rows[0].budget,
      agent_budget:agentBudgets.rows[0].budget,
      organization_used:monthUsage.rows[0].used,
      gateway:{
        state:gatewayState,
        total_events:gateway.rows[0].total_events,
        events_24h:gateway.rows[0].events_24h,
        last_event_at:lastEvent
      },
      recent_events:events.rows
    });
  }
  if(method==='GET' && p==='/api/agents') {
    const ids=await getOrgIds(user); const r=ids.length?await pool.query('SELECT a.id,a.org_id,a.name,a.team,a.environment,a.wallet,a.daily_limit,a.monthly_limit,a.max_payment,a.allowed_payees,a.status,a.created_at,a.last_seen_at,a.reported_version,a.runtime_status,CASE WHEN a.last_seen_at>=now()-interval '2 minutes' THEN 'online' ELSE 'offline' END AS connection_state,o.name org_name FROM agents a JOIN orgs o ON o.id=a.org_id WHERE a.org_id=ANY($1::uuid[]) ORDER BY a.created_at DESC',[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='POST' && p==='/api/agents') {
    const b=await body(req); if(!(await orgManageAccess(user,b.org_id))) return json(res,403,{error:'Organization access denied'});
    const id=crypto.randomUUID(), name=requireText(b.name,120), daily=amount(b.daily_limit||25), monthly=amount(b.monthly_limit||300), max=amount(b.max_payment||2);
    const payees=Array.isArray(b.allowed_payees)?b.allowed_payees.map(x=>requireText(x,128)): [];
    await pool.query('INSERT INTO agents(id,org_id,name,team,environment,wallet,daily_limit,monthly_limit,max_payment,allowed_payees) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [id,b.org_id,name,String(b.team||'Default').slice(0,120),String(b.environment||'demo'),b.wallet||null,daily,monthly,max,JSON.stringify(payees)]);
    await audit(b.org_id,user.id,'agent.created','agent',id,{name});
    return json(res,201,{id,name,org_id:b.org_id,status:'active'});
  }
  if(method==='PATCH' && (m=p.match(/^\/api\/agents\/([0-9a-f-]+)$/))) {
    const b=await body(req), id=m[1], r=await pool.query('SELECT * FROM agents WHERE id=$1',[id]);
    if(!r.rowCount || !(await orgManageAccess(user,r.rows[0].org_id))) return json(res,404,{error:'Agent not found'});
    const current=r.rows[0];
    const status=b.status===undefined?current.status:
      (b.status==='disabled'?'disabled':'active');
    const name=b.name===undefined?current.name:requireText(b.name,120);
    const team=b.team===undefined?current.team:requireText(b.team,120);
    const daily=b.daily_limit===undefined?current.daily_limit:amount(b.daily_limit);
    const monthly=b.monthly_limit===undefined?current.monthly_limit:amount(b.monthly_limit);
    const max=b.max_payment===undefined?current.max_payment:amount(b.max_payment);
    const payees=b.allowed_payees===undefined?current.allowed_payees:
      (Array.isArray(b.allowed_payees)?b.allowed_payees.map(x=>requireText(x,128)):null);
    if(payees===null) return json(res,400,{error:'allowed_payees must be an array'});
    const updated=await pool.query(
      `UPDATE agents SET name=$2,team=$3,daily_limit=$4,monthly_limit=$5,
       max_payment=$6,allowed_payees=$7,status=$8
       WHERE id=$1
       RETURNING id,org_id,name,team,daily_limit,monthly_limit,max_payment,allowed_payees,status`,
      [id,name,team,daily,monthly,max,JSON.stringify(payees),status]
    );
    await audit(current.org_id,user.id,'agent.settings_changed','agent',id,{
      name,daily_limit:Number(daily),monthly_limit:Number(monthly),
      max_payment:Number(max),status
    });
    return json(res,200,updated.rows[0]);
  }
  if(method==='GET' && p==='/api/policies') {
    const ids=await getOrgIds(user); const r=ids.length?await pool.query('SELECT * FROM policies WHERE org_id=ANY($1::uuid[]) ORDER BY created_at DESC',[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='POST' && p==='/api/policies') {
    const b=await body(req); if(!(await orgAccess(user,b.org_id))) return json(res,403,{error:'Organization access denied'});
    const doc=b.document||{}; const agentId=b.agent_id||null;
    if(agentId && !(await pool.query('SELECT 1 FROM agents WHERE id=$1 AND org_id=$2',[agentId,b.org_id])).rowCount) return json(res,400,{error:'Agent does not belong to organization'});
    const v=await pool.query('SELECT COALESCE(MAX(version),0)+1 v FROM policies WHERE org_id=$1 AND agent_id IS NOT DISTINCT FROM $2',[b.org_id,agentId]);
    const canonical=JSON.stringify(doc), digest=crypto.createHash('sha256').update(canonical).digest('hex');
    const id=crypto.randomUUID();
    await pool.query('INSERT INTO policies(id,org_id,agent_id,version,document,digest,created_by) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,b.org_id,agentId,v.rows[0].v,canonical,digest,user.id]);
    await audit(b.org_id,user.id,'policy.created','policy',id,{version:v.rows[0].v,digest});
    return json(res,201,{id,version:v.rows[0].v,digest,note:'Digest only; external signing not implemented in prototype'});
  }
  if(method==='GET' && p==='/api/transactions') {
    const ids=await getOrgIds(user); const r=ids.length?await pool.query(`SELECT t.*,a.name agent_name FROM transactions t JOIN agents a ON a.id=t.agent_id WHERE t.org_id=ANY($1::uuid[]) ORDER BY t.created_at DESC LIMIT 200`,[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='POST' && p==='/api/demo/transactions') {
    const b=await body(req), org=b.org_id, agent=b.agent_id;
    if(!(await orgManageAccess(user,org))) return json(res,403,{error:'Organization access denied'});
    const amt=amount(b.amount), payee=requireText(b.payee,128), key=requireText(b.idempotency_key||crypto.randomUUID(),128);
    const existing=await pool.query('SELECT * FROM transactions WHERE org_id=$1 AND idempotency_key=$2',[org,key]);
    if(existing.rowCount) return json(res,200,existing.rows[0]);
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const ar=await client.query('SELECT * FROM agents WHERE id=$1 AND org_id=$2 FOR UPDATE',[agent,org]);
      if(!ar.rowCount) throw new Error('Agent not found in organization');
      const a=ar.rows[0];
      const spent=await client.query(`SELECT COALESCE(SUM(amount),0) n FROM transactions WHERE agent_id=$1 AND created_at>=date_trunc('day',now()) AND status IN ('settled','signed','reserved')`,[agent]);
      const month=await client.query(`SELECT COALESCE(SUM(amount),0) n FROM transactions WHERE agent_id=$1 AND created_at>=date_trunc('month',now()) AND status IN ('settled','signed','reserved')`,[agent]);
      const orgSpend=await client.query(`SELECT COALESCE(SUM(amount),0) n FROM transactions WHERE org_id=$1 AND created_at>=date_trunc('month',now()) AND status IN ('settled','signed','reserved')`,[org]);
      const reasons=[];
      if(a.status!=='active') reasons.push('Agent is disabled');
      if(amt>Number(a.max_payment)) reasons.push('Maximum payment exceeded');
      if(Number(spent.rows[0].n)+amt>Number(a.daily_limit)) reasons.push('Daily budget exceeded');
      if(Number(month.rows[0].n)+amt>Number(a.monthly_limit)) reasons.push('Monthly agent budget exceeded');
      const or=await client.query('SELECT monthly_limit,status FROM orgs WHERE id=$1 FOR UPDATE',[org]);
      if(or.rows[0].status!=='active') reasons.push('Organization is disabled');
      if(Number(orgSpend.rows[0].n)+amt>Number(or.rows[0].monthly_limit)) reasons.push('Organization monthly budget exceeded');
      const allowed=a.allowed_payees||[];
      if(allowed.length && !allowed.includes(payee)) reasons.push('Payee is not allowlisted');
      const policy=await client.query(
        `SELECT document FROM policies WHERE org_id=$1 AND (agent_id=$2 OR agent_id IS NULL)
         ORDER BY (agent_id IS NOT NULL) DESC, version DESC LIMIT 1`,[org,agent]);
      if(policy.rowCount) {
        const doc=policy.rows[0].document||{};
        const policyMax=Number(doc.max_payment_usd);
        if(Number.isFinite(policyMax) && policyMax>0 && amt>policyMax) reasons.push('Policy maximum payment exceeded');
        if(doc.require_allowlisted_payee===true && !allowed.includes(payee)) reasons.push('Policy requires an allowlisted payee');
        if(Array.isArray(doc.allowed_payees) && !doc.allowed_payees.includes(payee)) reasons.push('Policy payee restriction failed');
      }
      const status=reasons.length?'blocked':'settled';
      const id=crypto.randomUUID();
      const ins=await client.query(`INSERT INTO transactions(id,org_id,agent_id,amount,payee,status,decision,reason,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [id,org,agent,amt,payee,status,status==='blocked'?'deny':'allow',reasons.join('; ')||'Demo policy checks passed',key]);
      await client.query('INSERT INTO audit(org_id,actor_id,action,target_type,target_id,details) VALUES($1,$2,$3,$4,$5,$6)',
        [org,user.id,'demo.transaction.evaluated','transaction',id,JSON.stringify({amount:amt,payee,status,reasons})]);
      await client.query('COMMIT'); return json(res,201,ins.rows[0]);
    } catch(e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  if(method==='POST' && (m=p.match(/^\/api\/agents\/([0-9a-f-]+)\/kill$/))) {
    const id=m[1], r=await pool.query('SELECT org_id FROM agents WHERE id=$1',[id]);
    if(!r.rowCount || !(await orgAccess(user,r.rows[0].org_id))) return json(res,404,{error:'Agent not found'});
    await pool.query('UPDATE agents SET status=\'disabled\' WHERE id=$1',[id]); await audit(r.rows[0].org_id,user.id,'agent.kill_switch','agent',id,{});
    return json(res,200,{ok:true,status:'disabled'});
  }
  if(method==='POST' && (m=p.match(/^\/api\/orgs\/([0-9a-f-]+)\/kill$/))) {
    const id=m[1]; if(!(await orgManageAccess(user,id))) return json(res,403,{error:'Organization access denied'});
    await pool.query('UPDATE orgs SET status=\'disabled\' WHERE id=$1',[id]); await pool.query('UPDATE agents SET status=\'disabled\' WHERE org_id=$1',[id]);
    await audit(id,user.id,'organization.kill_switch','organization',id,{});
    return json(res,200,{ok:true,status:'disabled'});
  }
  if(method==='GET' && p==='/api/audit') {
    const ids=await getOrgIds(user); const r=ids.length?await pool.query(`SELECT a.*,u.email actor_email FROM audit a LEFT JOIN users u ON u.id=a.actor_id WHERE a.org_id=ANY($1::uuid[]) ORDER BY a.created_at DESC LIMIT 200`,[ids]):{rows:[]};
    return json(res,200,r.rows);
  }
  if(method==='GET' && p==='/api/platform/analytics') {
    if(user.role!=='platform_admin') return json(res,403,{error:'Platform admin only'});
    const [users,orgs,agents,tx,events]=await Promise.all([
      pool.query('SELECT COUNT(*) n FROM users'),pool.query('SELECT COUNT(*) n FROM orgs'),
      pool.query('SELECT COUNT(*) n FROM agents'),pool.query('SELECT COUNT(*) n FROM transactions'),
      pool.query('SELECT COUNT(*) n FROM gateway_events')
    ]);
    return json(res,200,{users:users.rows[0].n,organizations:orgs.rows[0].n,agents:agents.rows[0].n,transactions:tx.rows[0].n,gateway_events:events.rows[0].n});
  }
  return json(res,404,{error:'Not found'});
}
const server=http.createServer(async(req,res)=>{
  try {
    if (isCrossOriginMutation(req)) return json(res,403,{error:'Cross-origin request blocked'});
    if (req.method==='POST' && ['/api/auth/login','/api/auth/register'].includes(req.url?.split('?')[0])) {
      const limit=loginRateLimiter.consume(loginRateLimitKey(req));
      if (!limit.allowed) {
        res.setHeader('retry-after',String(limit.retryAfterSeconds));
        return json(res,429,{error:'Too many login attempts. Try again later.'});
      }
    }
    await route(req,res);
  }
  catch(e){ console.error(e); if(!res.headersSent) json(res,400,{error:e.message||'Request failed'}); else res.destroy(); }
});
await initDb();
server.listen(PORT,'0.0.0.0',()=>console.log(`SpendGuard Cloud listening on ${PORT}`));
process.on('SIGTERM',async()=>{server.close();await pool.end();process.exit(0);});
