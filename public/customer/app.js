const $=s=>document.querySelector(s);
const views={
overview:{title:'Overview',eyebrow:'YOUR WORKSPACE',heading:'Good afternoon, Jordan',desc:'A clear view of your agents, spending and security posture.'},
agents:{title:'My agents',eyebrow:'INFRASTRUCTURE',heading:'Your AI agents',desc:'View connected agents and their reported activity.'},
wallets:{title:'Wallets',eyebrow:'ASSETS',heading:'Wallet overview',desc:'Wallet visibility and reported balances for this organization.'},
limits:{title:'Spending limits',eyebrow:'FINANCIAL CONTROLS',heading:'Spending limits',desc:'Understand the limits configured for your agents and teams.'},
rules:{title:'Payment rules',eyebrow:'POLICY MANAGEMENT',heading:'Payment rules',desc:'Review the controls that govern permitted payment activity.'},
transactions:{title:'Transactions',eyebrow:'ACTIVITY',heading:'Transaction history',desc:'Review recorded decisions and transaction events.'},
security:{title:'Security center',eyebrow:'PROTECTION',heading:'Security center',desc:'Review security signals reported to the Cloud workspace.'},
team:{title:'Team',eyebrow:'ORGANIZATION',heading:'Your team',desc:'Manage who can access this organization and what they can do.'},
billing:{title:'Billing & plan',eyebrow:'SUBSCRIPTION',heading:'Plan & billing',desc:'Understand your current plan and subscription settings.'},
settings:{title:'Settings',eyebrow:'PREFERENCES',heading:'Organization settings',desc:'Manage organization details and workspace preferences.'}
};
const demoNotice='<div class="notice">Design preview only. Figures and records on this screen are illustrative sample content, not live SpendGuard account data. Local Guard and Signer remain outside Cloud control.</div>';
function heading(v){return '<div class="page-heading"><div><div class="eyebrow">'+v.eyebrow+'</div><h1>'+v.heading+'</h1><p>'+v.desc+'</p></div><button class="period">Dec 1 – Dec 20, 2026　⌄</button></div>'}
function overview(){return heading(views.overview)+
'<div class="kpis"><article class="kpi"><label>Recorded spend · demo</label><strong>$6,420.00</strong><small class="up">Illustrative reporting period</small></article><article class="kpi"><label>Registered agents</label><strong>8</strong><small>3 teams · sample data</small></article><article class="kpi"><label>Recorded transactions</label><strong>1,284</strong><small>Cloud ledger preview</small></article><article class="kpi"><label>Blocked decisions · demo</label><strong>37</strong><small>Not a live Guard status</small></article></div>'+
'<div class="grid-main"><section class="card"><div class="card-head"><div><h2>Spending overview</h2><p>Illustrative activity · USD</p></div><button class="subtle" data-view="transactions">View transactions →</button></div><div class="chart-legend"><span><i class="dot"></i> Recorded demo spend</span><span><i class="dot blue"></i> Budget reference</span></div><div class="chart"><svg viewBox="0 0 700 190" preserveAspectRatio="none" role="img" aria-label="Illustrative spending trend"><defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#9b85ff" stop-opacity=".28"/><stop offset="1" stop-color="#9b85ff" stop-opacity="0"/></linearGradient></defs><g class="gridlines"><path d="M0 15H700 M0 55H700 M0 95H700 M0 135H700 M0 175H700"/></g><path class="area" d="M0 145 L70 125 L140 137 L210 90 L280 112 L350 68 L420 82 L490 43 L560 64 L630 28 L700 48 L700 175 L0 175Z"/><path class="line" d="M0 145 L70 125 L140 137 L210 90 L280 112 L350 68 L420 82 L490 43 L560 64 L630 28 L700 48"/></svg></div><div class="axis"><span>Dec 1</span><span>Dec 5</span><span>Dec 10</span><span>Dec 15</span><span>Dec 20</span></div></section>'+
'<section class="card"><div class="card-head"><div><h2>Recent activity</h2><p>Sample organization events</p></div><button class="subtle" data-view="transactions">See all →</button></div>'+
'<div class="event"><div class="symbol red">!</div><div class="event-copy"><b>Payment decision blocked</b><p>Research Agent 03 · Payee not allowlisted</p><small>Today · 09:42</small></div><span class="pill blocked">Blocked</span></div>'+
'<div class="event"><div class="symbol green">✓</div><div class="event-copy"><b>Transaction recorded</b><p>Research Agent 01 · $0.80</p><small>Today · 09:39</small></div><span class="pill allowed">Recorded</span></div>'+
'<div class="event"><div class="symbol amber">↗</div><div class="event-copy"><b>Limit threshold reached</b><p>Data Agent 02 · Monthly budget</p><small>Today · 09:31</small></div><span class="pill pending">Review</span></div>'+
'<div class="event"><div class="symbol green">+</div><div class="event-copy"><b>Agent registered</b><p>Research Agent 04 · Demo environment</p><small>Yesterday · 16:18</small></div><span class="pill allowed">Added</span></div></section></div>'+
'<div class="grid-bottom"><section class="card"><div class="card-head"><div><h2>Organization budget</h2><p>Illustrative monthly allocation</p></div><button class="subtle" data-view="limits">Manage →</button></div><div class="budget-total"><strong>$6,420</strong><span>of $10,000 sample budget</span><b>64.2%</b></div><div class="progress"><span></span></div><div class="budget-row"><i></i> Research team <b>$2,460</b></div><div class="budget-row"><i></i> Trading team <b>$1,820</b></div><div class="budget-row"><i></i> Data acquisition <b>$1,340</b></div></section>'+
'<section class="card"><div class="card-head"><div><h2>Agent inventory</h2><p>Sample registered agents</p></div><button class="subtle" data-view="agents">All agents →</button></div><div class="agent"><div class="initial">R1</div><span>Research Agent 01<small>Research · Demo</small></span><b>Active</b></div><div class="agent"><div class="initial">T2</div><span>Trading Agent 02<small>Trading · Demo</small></span><b>Active</b></div><div class="agent"><div class="initial">D1</div><span>Data Agent 01<small>Data · Demo</small></span><b>Paused</b></div></section>'+
'<section class="card"><div class="card-head"><div><h2>Security posture</h2><p>Cloud-observed signals</p></div><button class="subtle" data-view="security">Details →</button></div><div class="event"><div class="symbol green">✓</div><div class="event-copy"><b>Cloud API available</b><p>Application health endpoint</p></div></div><div class="event"><div class="symbol amber">—</div><div class="event-copy"><b>Guard status unknown</b><p>No live attestation in preview</p></div></div><div class="guard-note"><span class="shield">⛨</span><div><strong>Enforcement stays local</strong><p>Cloud reporting does not replace the customer’s local Guard or isolated Signer.</p></div></div></section></div>'+demoNotice}
function table(headers,rows){return '<div class="table-wrap"><table><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function featurePage(key){const v=views[key];let cards={agents:[['Connected agents','8 registered in this sample workspace.'],['Environments','Demo and staging labels are shown separately.'],['Agent health','Cloud event freshness is not proof of local process health.'],['Connect an agent','A guided pairing flow will issue a scoped Gateway credential.']],wallets:[['Wallet directory','View customer-managed wallet references.'],['Network coverage','Network and address metadata, without custody of keys.'],['Balances','Balance data requires an explicit trusted data source.']],limits:[['Organization monthly cap','$10,000 illustrative monthly allocation.'],['Agent daily cap','Per-agent limits remain enforced by local Guard.'],['Approval thresholds','High-value actions can require additional review.']],rules:[['Allowed recipients','Review destination allowlists by agent.'],['Transaction ceilings','Maximum amount per transaction.'],['Network restrictions','Allowed networks and asset policies.'],['Approval workflow','Escalation rules for exceptional requests.']],security:[['Security events','Cloud-ingested events and audit trail.'],['Credential management','Rotate Gateway credentials and review access.'],['Guard connectivity','Requires a signed, authenticated agent heartbeat.'],['Incident response','Documented response workflow and owner notifications.']],team:[['Members','Invite colleagues to this organization.'],['Roles','Owner, Admin, Finance, Security and Viewer.'],['Invitations','Time-limited, single-use invitation links.']],billing:[['Current plan','Plan selection will be connected to a billing provider.'],['Usage','Usage metrics based on recorded Cloud data.'],['Invoices','Invoice history requires billing integration.']],settings:[['Organization profile','Name, region and workspace preferences.'],['Authentication','Google sign-in and email login.'],['Security','Sessions, recovery and future MFA settings.']]};
let data=cards[key]||cards.settings;return heading(v)+'<div class="feature-grid">'+data.map(x=>'<article class="feature"><h3>'+x[0]+'</h3><p>'+x[1]+'</p><span class="feature-tag">CUSTOMER WORKSPACE</span></article>').join('')+'</div>'+demoNotice}
function transactions(){return heading(views.transactions)+table(['REFERENCE','AGENT','AMOUNT','DECISION','TIME'],[['TX-10482','Research Agent 01','$0.80','<span class="pill allowed">Recorded · demo</span>','Dec 20 · 09:39'],['TX-10481','Research Agent 03','$12.40','<span class="pill blocked">Blocked · demo</span>','Dec 20 · 09:42'],['TX-10480','Data Agent 02','$4.20','<span class="pill pending">Review · demo</span>','Dec 20 · 09:31']])+demoNotice}
function render(key){const v=views[key]||views.overview;$('#crumb').textContent=v.title;$('#content').innerHTML=key==='overview'?overview():key==='transactions'?transactions():key==='agents'?heading(views.agents)+'<section class="card" id="agents-list"><div class="empty-state">Loading registered agents…</div></section>':featurePage(key);document.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('active',b.dataset.view===key));$('#content').querySelectorAll('[data-view]').forEach(b=>b.addEventListener('click',()=>render(b.dataset.view)));if(key==='agents')loadAgents()}
async function loadAgents(){
  const target=$('#agents-list');if(!target)return;
  try{
    const response=await fetch('/api/agents',{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw new Error(response.status===401?'Your session has expired. Please sign in again.':'Could not load agents ('+response.status+').');
    const agents=await response.json();if(!Array.isArray(agents))throw new Error('Unexpected agents response.');
    const count=$('#nav .count');if(count)count.textContent=String(agents.length);
    if(!agents.length){target.innerHTML='<div class="empty-state">No agents are registered in your organization yet.<br>When an agent is registered, it will appear here.</div>';return;}
    const money=value=>Number.isFinite(Number(value))?'
$('#nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b)render(b.dataset.view)});document.querySelectorAll('nav:not(#nav) [data-view]').forEach(b=>b.addEventListener('click',()=>render(b.dataset.view)));
const authApi=async(path,data)=>{const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(data||{})});const payload=await response.json().catch(()=>({error:'Unexpected server response'}));if(!response.ok)throw new Error(payload.error||'Request failed');return payload};
function authScreen(message='',invite=false){
  const inviteToken=new URLSearchParams(location.search).get('invite');
  const googleHref=invite&&inviteToken?'/api/auth/google?invite='+encodeURIComponent(inviteToken):'/api/auth/google';
  const githubHref=invite&&inviteToken?'/api/auth/github?invite='+encodeURIComponent(inviteToken):'/api/auth/github';
  const params=new URLSearchParams(location.search),googleError=params.get('google_error'),githubError=params.get('github_error');
  const providerError=googleError?'Google':githubError?'GitHub':'';
  const providerStatus=googleError||githubError;
  const providerMessage=providerStatus==='unavailable'?providerError+' sign-in is not configured yet.':providerStatus==='cancelled'?providerError+' sign-in was cancelled.':providerStatus?providerError+' sign-in could not be completed. Please try again.':'';
  message=message||providerMessage;
  $('#content').innerHTML='<section class="auth-shell"><div class="auth-card"><div class="auth-brand"><span class="mark">S</span><div><b>SpendGuard</b><small>CUSTOMER WORKSPACE</small></div></div><div class="eyebrow">SECURE CUSTOMER ACCESS</div><h1>Welcome to SpendGuard</h1><p class="auth-intro">'+(invite?'Continue with the Google or GitHub account matching the invited email address.':'Sign in or create your SpendGuard workspace securely with a trusted identity provider.')+'</p><div class="oauth-buttons"><a class="google-auth-button" href="'+googleHref+'"><span aria-hidden="true">G</span> Continue with Google</a><a class="github-auth-button" href="'+githubHref+'"><span aria-hidden="true">●</span> Continue with GitHub</a></div><p class="auth-message" role="status">'+escapeAuthText(message)+'</p><p class="auth-footnote">New accounts are created only from provider-verified email addresses. Google sign-in uses its verified Google email; GitHub sign-in uses its verified primary email. Existing verified accounts with the same email are linked securely. Email and password registration is currently unavailable.</p></div></section>';
}
function escapeAuthText(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function finishAuthentication(){
  const invite=new URLSearchParams(location.search).get('invite');
  if(invite){await authApi('/api/invitations/accept',{token:invite});history.replaceState({},'',location.pathname);}
  const me=await fetch('/api/me',{credentials:'same-origin',cache:'no-store'});if(!me.ok)throw new Error('Your session could not be verified. Please sign in again.');
  const user=await me.json();
  document.body.classList.add('authenticated');
  const top=$('.top-right');if(top&&!$('#customer-logout')){const b=document.createElement('button');b.id='customer-logout';b.className='logout-button';b.textContent='Sign out';b.addEventListener('click',async()=>{b.disabled=true;try{await authApi('/api/auth/logout',{});document.body.classList.remove('authenticated');history.replaceState({},'',location.pathname);authScreen('You have been signed out.');}catch(error){b.disabled=false;alert('Could not sign out: '+error.message);}});top.prepend(b);}
  const crumb=$('.crumb');if(crumb)crumb.insertAdjacentHTML('beforeend',' <span>/</span> <b>'+escapeAuthText(user.email)+'</b>');
  render('overview');
}
async function bootCustomerAuth(){
  const params=new URLSearchParams(location.search),verify=params.get('verify'),invite=params.get('invite'),google=params.get('google'),github=params.get('github');
  if((google==='success'||github==='success')&&!invite){history.replaceState({},'',location.pathname);}
  if(verify){$('#content').innerHTML='<section class="auth-shell"><div class="auth-card"><h1>Verifying your email…</h1><p class="auth-message">Please wait while we securely activate your workspace.</p></div></section>';try{await authApi('/api/auth/verify-email',{token:verify});history.replaceState({},'',location.pathname);await finishAuthentication();}catch(error){authScreen(error.message,Boolean(invite));}return;}
  let session;
  try { session=await fetch('/api/me',{credentials:'same-origin',cache:'no-store'}); }
  catch { authScreen('Could not reach the SpendGuard authentication service. Check your connection and try again.',Boolean(invite)); return; }
  if(session.ok){
    try {
      if(invite){await authApi('/api/invitations/accept',{token:invite});history.replaceState({},'',location.pathname);}
      await finishAuthentication();
    } catch(error) { authScreen(error.message,Boolean(invite)); }
    return;
  }
  authScreen(invite?'You have an organization invitation. Sign in with the invited email address to accept it.':'',Boolean(invite));
}
bootCustomerAuth();

+Number(value).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}):'—';
    const rows=agents.map(agent=>[
      '<strong>'+escapeAuthText(agent.name||'Unnamed agent')+'</strong><small class="agent-meta">'+escapeAuthText(agent.org_name||'')+'</small>',
      escapeAuthText(agent.team||'—'),
      escapeAuthText(agent.environment||'—'),
      agent.wallet?'<code>'+escapeAuthText(agent.wallet)+'</code>':'Not linked',
      money(Number(agent.daily_limit)),
      money(Number(agent.monthly_limit)),
      '<span class="pill '+(agent.status==='active'?'allowed':'blocked')+'">'+escapeAuthText(agent.status||'unknown')+'</span>'
    ]);
    target.innerHTML=table(['AGENT','TEAM','ENVIRONMENT','WALLET','DAILY LIMIT','MONTHLY LIMIT','STATUS'],rows);
  }catch(error){target.innerHTML='<div class="empty-state">'+escapeAuthText(error.message||'Could not load agents.')+'</div>';}
}
$('#nav').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b)render(b.dataset.view)});document.querySelectorAll('nav:not(#nav) [data-view]').forEach(b=>b.addEventListener('click',()=>render(b.dataset.view)));
const authApi=async(path,data)=>{const response=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},credentials:'same-origin',body:JSON.stringify(data||{})});const payload=await response.json().catch(()=>({error:'Unexpected server response'}));if(!response.ok)throw new Error(payload.error||'Request failed');return payload};
function authScreen(message='',invite=false){
  const inviteToken=new URLSearchParams(location.search).get('invite');
  const googleHref=invite&&inviteToken?'/api/auth/google?invite='+encodeURIComponent(inviteToken):'/api/auth/google';
  const githubHref=invite&&inviteToken?'/api/auth/github?invite='+encodeURIComponent(inviteToken):'/api/auth/github';
  const params=new URLSearchParams(location.search),googleError=params.get('google_error'),githubError=params.get('github_error');
  const providerError=googleError?'Google':githubError?'GitHub':'';
  const providerStatus=googleError||githubError;
  const providerMessage=providerStatus==='unavailable'?providerError+' sign-in is not configured yet.':providerStatus==='cancelled'?providerError+' sign-in was cancelled.':providerStatus?providerError+' sign-in could not be completed. Please try again.':'';
  message=message||providerMessage;
  $('#content').innerHTML='<section class="auth-shell"><div class="auth-card"><div class="auth-brand"><span class="mark">S</span><div><b>SpendGuard</b><small>CUSTOMER WORKSPACE</small></div></div><div class="eyebrow">SECURE CUSTOMER ACCESS</div><h1>Welcome to SpendGuard</h1><p class="auth-intro">'+(invite?'Continue with the Google or GitHub account matching the invited email address.':'Sign in or create your SpendGuard workspace securely with a trusted identity provider.')+'</p><div class="oauth-buttons"><a class="google-auth-button" href="'+googleHref+'"><span aria-hidden="true">G</span> Continue with Google</a><a class="github-auth-button" href="'+githubHref+'"><span aria-hidden="true">●</span> Continue with GitHub</a></div><p class="auth-message" role="status">'+escapeAuthText(message)+'</p><p class="auth-footnote">New accounts are created only from provider-verified email addresses. Google sign-in uses its verified Google email; GitHub sign-in uses its verified primary email. Existing verified accounts with the same email are linked securely. Email and password registration is currently unavailable.</p></div></section>';
}
function escapeAuthText(value){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function finishAuthentication(){
  const invite=new URLSearchParams(location.search).get('invite');
  if(invite){await authApi('/api/invitations/accept',{token:invite});history.replaceState({},'',location.pathname);}
  const me=await fetch('/api/me',{credentials:'same-origin',cache:'no-store'});if(!me.ok)throw new Error('Your session could not be verified. Please sign in again.');
  const user=await me.json();
  document.body.classList.add('authenticated');
  const top=$('.top-right');if(top&&!$('#customer-logout')){const b=document.createElement('button');b.id='customer-logout';b.className='logout-button';b.textContent='Sign out';b.addEventListener('click',async()=>{b.disabled=true;try{await authApi('/api/auth/logout',{});document.body.classList.remove('authenticated');history.replaceState({},'',location.pathname);authScreen('You have been signed out.');}catch(error){b.disabled=false;alert('Could not sign out: '+error.message);}});top.prepend(b);}
  const crumb=$('.crumb');if(crumb)crumb.insertAdjacentHTML('beforeend',' <span>/</span> <b>'+escapeAuthText(user.email)+'</b>');
  render('overview');
}
async function bootCustomerAuth(){
  const params=new URLSearchParams(location.search),verify=params.get('verify'),invite=params.get('invite'),google=params.get('google'),github=params.get('github');
  if((google==='success'||github==='success')&&!invite){history.replaceState({},'',location.pathname);}
  if(verify){$('#content').innerHTML='<section class="auth-shell"><div class="auth-card"><h1>Verifying your email…</h1><p class="auth-message">Please wait while we securely activate your workspace.</p></div></section>';try{await authApi('/api/auth/verify-email',{token:verify});history.replaceState({},'',location.pathname);await finishAuthentication();}catch(error){authScreen(error.message,Boolean(invite));}return;}
  let session;
  try { session=await fetch('/api/me',{credentials:'same-origin',cache:'no-store'}); }
  catch { authScreen('Could not reach the SpendGuard authentication service. Check your connection and try again.',Boolean(invite)); return; }
  if(session.ok){
    try {
      if(invite){await authApi('/api/invitations/accept',{token:invite});history.replaceState({},'',location.pathname);}
      await finishAuthentication();
    } catch(error) { authScreen(error.message,Boolean(invite)); }
    return;
  }
  authScreen(invite?'You have an organization invitation. Sign in with the invited email address to accept it.':'',Boolean(invite));
}
bootCustomerAuth();

