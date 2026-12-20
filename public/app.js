const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url, opts = {}) {
  const r = await fetch('/api' + url, {...opts, headers:{'content-type':'application/json', ...(opts.headers||{})}});
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(d.error || `Ошибка запроса (${r.status})`);
  return d;
}
let me = null, orgs = [], agents = [], tab = 'overview';
const money = n => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'USD',maximumFractionDigits:6}).format(Number(n||0));
function numberValue(v, title) {
  const normalized = String(v ?? '').trim().replace(/\s/g,'').replace(',', '.');
  const n = Number(normalized);
  if (!normalized || !Number.isFinite(n) || n <= 0) throw Error(`Проверьте поле «${title}»: введите число больше нуля. Например, 0,79.`);
  if ((normalized.split('.')[1] || '').length > 6) throw Error(`Поле «${title}»: максимум 6 знаков после разделителя. Например, 0,790001.`);
  if (n > 1000000000) throw Error(`Поле «${title}»: сумма не должна превышать 1 000 000 000 USD.`);
  return n;
}
function amountField(name, label, value, help, required=true) {
  return `<label class="field"><span>${label}${required?' <b>*</b>':''}</span><input name="${name}" type="text" inputmode="decimal" autocomplete="off" placeholder="Например, 0,79" value="${value ?? ''}" ${required?'required':''}><small>${help || 'Можно использовать точку или запятую. Например: 0,79'}</small></label>`;
}
function textField(name,label,placeholder='',value='',help='') {
  return `<label class="field"><span>${label} <b>*</b></span><input name="${name}" type="text" placeholder="${placeholder}" value="${esc(value)}" required>${help?`<small>${help}</small>`:''}</label>`;
}
function table(headers, rows) {
  return `<div class="tablewrap"><table><thead><tr>${headers.map(x=>`<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(x=>`<td>${x??''}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${headers.length}" class="empty">Пока нет записей</td></tr>`}</tbody></table></div>`;
}
function notice(id, message, type='info') { const el = document.getElementById(id); if(el){el.className=`notice ${type}`;el.textContent=message;} }
async function refreshBase(){ orgs=await api('/orgs'); agents=await api('/agents'); }
async function boot(){
  try { me=await api('/me'); $('#login').hidden=true; $('#app').hidden=false; $('#userbar').textContent=me.email+' · '+(me.role==='platform_admin'?'администратор платформы':'пользователь'); $('#adminTab').hidden=me.role!=='platform_admin'; await refreshBase(); await render(); }
  catch { $('#login').hidden=false; $('#app').hidden=true; }
}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('/auth/login',{method:'POST',body:JSON.stringify({email:f.get('email'),password:f.get('password')})});$('#loginError').textContent='';await boot()}catch(x){$('#loginError').textContent=x.message}});
$('#logout').onclick=async()=>{await api('/auth/logout',{method:'POST'});location.reload()};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.removeAttribute('aria-current'));b.setAttribute('aria-current','page');render()});
function orgSelect(name='org_id', selected='') { return `<label class="field"><span>Организация <b>*</b></span><select name="${name}" required>${orgs.map(o=>`<option value="${o.id}" ${o.id===selected?'selected':''}>${esc(o.name)}</option>`).join('')}</select><small>Выберите рабочее пространство, к которому относится запись.</small></label>`; }
function agentSelect(orgId='', name='agent_id') { const list=agents.filter(a=>!orgId||a.org_id===orgId); return `<label class="field"><span>Агент <b>*</b></span><select name="${name}" required ${list.length?'':'disabled'}>${list.map(a=>`<option value="${a.id}">${esc(a.name)} · ${esc(a.org_name)}</option>`).join('')}</select><small>${list.length?'Выберите агента, для которого проверяется операция.':'Сначала создайте агента в разделе «Агенты».'}</small></label>`; }
async function render(){
 const v=$('#view');
 try {
  if(tab==='overview'){
   const d=await api('/overview');
   const remaining=Math.max(0,Number(d.organization_budget||0)-Number(d.organization_used||0));
   const gwLabel=({no_events:'Нет событий',recent_activity:'Недавняя активность',stale:'Давно не было событий'})[d.gateway?.state]||'Нет данных';
   v.innerHTML=`<h2>Обзор</h2>
   <p class="intro">Расходы, бюджеты, агенты и поступление событий Guard.</p>
   <div class="grid">
   ${[['Расходы за всё время',money(d.spend)],['Зарезервировано',money(d.reserved)],
   ['Активные агенты',d.agents],['Заблокированные операции',d.blocked],
   ['Всего операций',d.transactions],['Организации',d.orgs],
   ['Бюджет организаций / месяц',money(d.organization_budget)],
   ['Использовано в этом месяце',money(d.organization_used)],
   ['Остаток бюджета организаций',money(remaining)],
   ['Месячные лимиты агентов суммарно',money(d.agent_budget)],
   ['События Gateway за 24 часа',d.gateway?.events_24h||0],
   ['Всего событий Gateway',d.gateway?.total_events||0]]
   .map(x=>`<div class="metric"><span>${x[0]}</span><strong>${x[1]}</strong></div>`).join('')}
   </div>
   <div class="panel"><h3>Gateway</h3>
   <p><span class="tag">${esc(gwLabel)}</span></p>
   <p class="muted">Последнее событие: ${d.gateway?.last_event_at?new Date(d.gateway.last_event_at).toLocaleString('ru-RU'):'ещё не поступало'}.</p>
   <p class="muted">Статус отражает время последнего события, а не проверку сетевого соединения агента.</p></div>
   <h3>Последние события</h3>
   ${table(['Время','Организация','Агент','Тип','Stream / seq'],
     (d.recent_events||[]).map(e=>[
       new Date(e.received_at).toLocaleString('ru-RU'),esc(e.org_name),
       esc(e.agent_name),esc(e.event_type),
       esc(`${e.payload?.stream||'—'} / ${e.payload?.seq??'—'}`)
     ]))}
   <p class="muted">Это демонстрационные данные. Они не подтверждают расчёты в блокчейне.</p>`;
  }
  if(tab==='orgs'){
   v.innerHTML=`<h2>Организации</h2><p class="intro">Рабочие пространства и месячные бюджеты.</p><div class="panel"><h3>Создать организацию</h3><form id="orgForm">${textField('name','Название организации','Например, Marketing Team')}${amountField('monthly_limit','Месячный бюджет организации','1000','Максимальная сумма расходов всех агентов организации за календарный месяц.') }<button>Создать организацию</button><p id="orgMsg" class="notice" aria-live="polite"></p></form></div>${table(['Организация','Статус','Месячный бюджет','Действие'],orgs.map(o=>[esc(o.name),`<span class="tag">${esc(o.status)}</span>`,money(o.monthly_limit),`<button class="secondary" data-org-edit="${o.id}">Изменить бюджет</button>`]))}`;
   $('#orgForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('/orgs',{method:'POST',body:JSON.stringify({name:f.get('name'),monthly_limit:numberValue(f.get('monthly_limit'),'Месячный бюджет')})});await refreshBase();render()}catch(x){notice('orgMsg',x.message,'error')}};
   v.querySelectorAll('[data-org-edit]').forEach(b=>b.onclick=async()=>{
     const o=orgs.find(x=>x.id===b.dataset.orgEdit); if(!o)return;
     const value=prompt('Новый месячный бюджет организации (USD):',o.monthly_limit);
     if(value===null)return;
     try{await api('/orgs/'+o.id,{method:'PATCH',body:JSON.stringify({monthly_limit:numberValue(value,'Месячный бюджет')})});await refreshBase();render()}
     catch(x){alert(x.message)}
   });
  }
  if(tab==='agents'){
   v.innerHTML=`<h2>Агенты</h2><p class="intro">Агенты, их финансовые ограничения и состояние.</p><div class="panel"><h3>Зарегистрировать агента</h3><form id="agentForm">${orgSelect()}${textField('name','Название агента','Например, Research Agent')}${textField('team','Команда','Например, Default','Default')}<div class="formgrid">${amountField('daily_limit','Дневной лимит','25','Сколько агент может потратить за один календарный день.')}${amountField('monthly_limit','Месячный лимит','300','Сколько агент может потратить за календарный месяц.')}${amountField('max_payment','Максимум на одну операцию','2','Любая отдельная операция выше этой суммы будет заблокирована.')}</div><label class="field"><span>Разрешённые получатели</span><input name="allowed_payees" placeholder="Например: vendor-1, 0xabc..." ><small>Необязательно. Перечислите идентификаторы через запятую. Если оставить пустым, ограничение по списку не применяется.</small></label><button>Создать агента</button><p id="agentMsg" class="notice" aria-live="polite"></p></form></div>${table(['Агент','Организация','В день','В месяц','Максимум за операцию','Статус','Действия'],agents.map(a=>[esc(a.name),esc(a.org_name),money(a.daily_limit),money(a.monthly_limit),money(a.max_payment),`<span class="tag">${esc(a.status)}</span>`,`<button class="secondary" data-agent-edit="${a.id}">Изменить</button> ${a.status==='active'?`<button class="danger" data-kill="${a.id}">Остановить</button>`:`<button class="secondary" data-enable="${a.id}">Включить</button>`}`]))}`;
   $('#agentForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{await api('/agents',{method:'POST',body:JSON.stringify({org_id:f.get('org_id'),name:f.get('name'),team:f.get('team'),daily_limit:numberValue(f.get('daily_limit'),'Дневной лимит'),monthly_limit:numberValue(f.get('monthly_limit'),'Месячный лимит'),max_payment:numberValue(f.get('max_payment'),'Максимум на одну операцию'),allowed_payees:f.get('allowed_payees').split(',').map(x=>x.trim()).filter(Boolean)})});await refreshBase();render()}catch(x){notice('agentMsg',x.message,'error')}};
   v.querySelectorAll('[data-agent-edit]').forEach(b=>b.onclick=async()=>{
     const a=agents.find(x=>x.id===b.dataset.agentEdit);if(!a)return;
     const name=prompt('Название агента:',a.name);if(name===null)return;
     const daily=prompt('Дневной лимит USD:',a.daily_limit);if(daily===null)return;
     const monthly=prompt('Месячный лимит USD:',a.monthly_limit);if(monthly===null)return;
     const max=prompt('Максимум на одну операцию USD:',a.max_payment);if(max===null)return;
     const payees=prompt('Разрешённые получатели через запятую (пусто = без allowlist):',(a.allowed_payees||[]).join(', '));if(payees===null)return;
     try{
       await api('/agents/'+a.id,{method:'PATCH',body:JSON.stringify({
         name,daily_limit:numberValue(daily,'Дневной лимит'),
         monthly_limit:numberValue(monthly,'Месячный лимит'),
         max_payment:numberValue(max,'Максимум на операцию'),
         allowed_payees:payees.split(',').map(x=>x.trim()).filter(Boolean)
       })});
       await refreshBase();render();
     }catch(x){alert(x.message)}
   });
   v.querySelectorAll('[data-enable]').forEach(b=>b.onclick=async()=>{
     if(!confirm('Включить агента?'))return;
     try{await api('/agents/'+b.dataset.enable,{method:'PATCH',body:JSON.stringify({status:'active'})});await refreshBase();render()}
     catch(x){alert(x.message)}
   });
   v.querySelectorAll('[data-kill]').forEach(b=>b.onclick=async()=>{
     if(!confirm('Остановить этого агента? Новые операции будут блокироваться.'))return;
     try{await api(`/agents/${b.dataset.kill}/kill`,{method:'POST'});await refreshBase();render()}
     catch(x){alert(x.message)}
   });
  }
  if(tab==='gateway'){
   const events=await api('/gateway/events');
   v.innerHTML=`<h2>Подключение Gateway</h2><p class="intro">Создайте отдельный credential для конкретного агента. Токен показывается один раз и хранится в Cloud только в виде SHA-256-хеша.</p>${table(['Агент','Организация','Статус','Credential'],agents.map(x=>[esc(x.name),esc(x.org_name),esc(x.status),`<button data-gateway-token="${x.id}" ${x.status!=='active'?'disabled':''}>Выпустить / заменить токен</button>`]))}<p id="gatewayMsg" class="notice" aria-live="polite"></p><div class="panel"><strong>Важно</strong><p>После выпуска сохраните токен в защищённом файле конфигурации на VPS. Повторно посмотреть его в Cloud нельзя. Выпуск нового токена немедленно отзывает предыдущий.</p></div><h3>Полученные события Guard</h3>${table(['Дата','Агент','Тип события','Stream / seq'],events.map(e=>[new Date(e.received_at).toLocaleString('ru-RU'),esc(e.agent_name),esc(e.event_type),esc(`${e.payload.stream} / ${e.payload.seq}`)]))}`;
   v.querySelectorAll('[data-gateway-token]').forEach(b=>b.onclick=async()=>{if(!confirm('Выпустить новый токен? Старый Gateway credential перестанет работать.'))return;try{const d=await api(`/agents/${b.dataset.gatewayToken}/gateway-token`,{method:'POST',body:'{}'});const msg=`Сохраните токен сейчас — повторно он не будет показан. Agent ID: ${d.agent_id} | Token: ${d.token}`;notice('gatewayMsg',msg,'success');}catch(e){notice('gatewayMsg',e.message,'error')}});
  }
  if(tab==='policies'){
   const rows=await api('/policies');
   v.innerHTML=`<h2>Политики</h2><p class="intro">Политика задаёт дополнительные правила проверки. Этот раздел предназначен для настройки JSON-документа; если вы пока не интегрируете Gateway, его можно не менять.</p><div class="panel"><h3>Создать версию политики</h3><form id="policyForm">${orgSelect()}<label class="field"><span>Применить к агенту</span><select name="agent_id"><option value="">Всем агентам организации</option>${agents.map(a=>`<option value="${a.id}">${esc(a.name)}</option>`).join('')}</select></label><label class="field"><span>Документ политики (JSON)</span><textarea name="document" rows="7">{\n  "mode": "demo",\n  "max_payment_usd": 2,\n  "require_allowlisted_payee": true\n}</textarea><small>Не меняйте формат, если не уверены в назначении параметров.</small></label><button>Сохранить новую версию</button><p id="policyMsg" class="notice" aria-live="polite"></p></form></div>${table(['Версия','Организация','Агент','SHA-256','Создана'],rows.map(p=>[p.version,esc(orgs.find(o=>o.id===p.org_id)?.name||p.org_id),esc(agents.find(a=>a.id===p.agent_id)?.name||'Все агенты'),`<code>${esc(p.digest)}</code>`,new Date(p.created_at).toLocaleString('ru-RU')]))}`;
   $('#policyForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);let doc;try{doc=JSON.parse(f.get('document'))}catch{notice('policyMsg','Документ содержит ошибку: проверьте синтаксис JSON.','error');return}try{await api('/policies',{method:'POST',body:JSON.stringify({org_id:f.get('org_id'),agent_id:f.get('agent_id')||null,document:doc})});render()}catch(x){notice('policyMsg',x.message,'error')}};
  }
  if(tab==='transactions'){
   const rows=await api('/transactions');
   v.innerHTML=`<h2>Проверка тестовой операции</h2><p class="intro">Здесь можно проверить, разрешит ли политика условный платёж. Деньги не переводятся и транзакция не отправляется в блокчейн.</p><div class="panel"><h3>Параметры операции</h3><form id="txForm">${orgSelect()}<div id="txAgent">${agentSelect(orgs[0]?.id||'')}</div>${amountField('amount','Сумма операции (USD)','0,79','Введите любую положительную сумму: 0,79 или 12,345678. Поддерживаются точка и запятая, до 6 знаков после разделителя.')}${textField('payee','Получатель / идентификатор','Например, vendor-1 или адрес кошелька')}<button>Проверить по политике</button><p id="txResult" class="notice" aria-live="polite"></p></form></div><h3>История тестовых операций</h3>${table(['Дата и время','Агент','Сумма','Получатель','Результат','Причина'],rows.map(t=>[new Date(t.created_at).toLocaleString('ru-RU'),esc(t.agent_name),money(t.amount),esc(t.payee),`<span class="tag ${t.status==='blocked'?'blocked':''}">${t.status==='blocked'?'Заблокирована':'Разрешена (демо)'}</span>`,esc(t.reason)]))}`;
   const orgInput=$('#txForm').elements.org_id;
   orgInput.onchange=()=>{$('#txAgent').innerHTML=agentSelect(orgInput.value)};
   $('#txForm').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);try{const d=await api('/demo/transactions',{method:'POST',body:JSON.stringify({org_id:f.get('org_id'),agent_id:f.get('agent_id'),amount:numberValue(f.get('amount'),'Сумма операции'),payee:f.get('payee')})});notice('txResult',`${d.status==='blocked'?'ОПЕРАЦИЯ ЗАБЛОКИРОВАНА':'ОПЕРАЦИЯ РАЗРЕШЕНА (ДЕМО)'} — ${d.reason}`,d.status==='blocked'?'error':'success');const updated=await api('/transactions');const msg=$('#txResult').textContent;render().then(()=>notice('txResult',msg,d.status==='blocked'?'error':'success'));}catch(x){notice('txResult',x.message,'error')}};
  }
  if(tab==='audit'){
   const rows=await api('/audit');v.innerHTML=`<h2>Журнал действий</h2><p class="intro">История административных действий и изменений в системе.</p>${table(['Дата и время','Пользователь','Действие','Объект','Детали'],rows.map(a=>[new Date(a.created_at).toLocaleString('ru-RU'),esc(a.actor_email||'система'),esc(a.action),esc(a.target_type||'')+' '+esc(a.target_id||''),esc(JSON.stringify(a.details))]))}`;
  }
  if(tab==='admin'){
   const d=await api('/platform/analytics');v.innerHTML=`<h2>Администрирование платформы</h2><p class="intro">Сводные технические показатели SpendGuard Cloud.</p><div class="grid">${Object.entries(d).map(([k,val])=>`<div class="metric"><span>${esc(({users:'Пользователи',organizations:'Организации',agents:'Агенты',transactions:'Операции',gateway_events:'События Gateway'})[k]||k)}</span><strong>${esc(val)}</strong></div>`).join('')}</div><p class="muted">Собираются только операционные счётчики. Промпты и секреты не собираются.</p>`;
  }
 } catch(e){v.innerHTML=`<div class="panel error">Не удалось загрузить раздел: ${esc(e.message)}</div>`;}
}
boot();
