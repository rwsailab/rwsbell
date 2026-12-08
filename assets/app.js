/* RWS School Soundtrack · UI/API integration client v1
   The iMac is the authority. This file DOES NOT schedule or play school bells.
   To preview without API: open index.html?demo=1 (clearly labeled demo).
*/
(() => {
  'use strict';
  const API = '/api/v1';
  const TZ = 'America/Costa_Rica';
  const pages = [
    ['home',"Hoy",'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none"/>'],
    ['schedule',"Horarios",'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v5l3 1.8"/>'],
    ['calendar',"Calendario",'<rect x="4" y="6" width="16" height="14" rx="2.5"/><path d="M4 10h16M8 4v4m8-4v4m-8 6h2m4 0h2m-8 3h2"/>'],
    ['library',"Música",'<path d="M10 17V6l9-2v11m-9-5 9-2"/><ellipse cx="7" cy="17.5" rx="3" ry="2.5"/><ellipse cx="16" cy="15.5" rx="3" ry="2.5"/>'],
  ];
  const extraPages = { updates:"Actualizaciones", calendar:"Calendario", simulator:"Simulador", system:"Diagnóstico" };
  const weekdayLabels = {
    monday:"Lun", tuesday:"Mar", wednesday:"Mié", thursday:"Jue", friday:"Vie", saturday:"Sáb", sunday:"Dom",
  };
  const blockTypes = {
    class:{label:"Clase",signature:'rws:horn-call',time:'08:00'},
    lunch:{label:"Almuerzo",signature:'rws:gong',time:'12:00'},
    snack:{label:"Merienda",signature:'rws:soft-bell',time:'15:00'},
    other:{label:"Otro momento",signature:'rws:wood',time:'10:00'},
  };
  const urlParams = new URLSearchParams(window.location.search);
  let language = 'es';
  try { if(localStorage.getItem('rws.language')==='en')language='en'; } catch {}
  if(['es','en'].includes(urlParams.get('lang'))){
    language=urlParams.get('lang');
    try { localStorage.setItem('rws.language',language); } catch {}
  }
  const t = (message, values) => RWSI18n.translate(language, message, values);
  const publicSite = document.querySelector('meta[name="rws-site"]')?.content === 'public';
  const DEMO = publicSite || urlParams.get('demo') === '1' || location.protocol === 'file:';
  const app = {
    page:'home', busy:false, error:null, data:null, demo:DEMO, lastLoad:null,
    occurrencesDay:null, refreshingToday:false, lastTodayPoll:0, simDate:crDate(new Date()), simTime:'07:45', selectedGenre:t("Todas"),
    simSample:true, simulation:null, simRequest:0, audioResult:'', audioTesting:false,
    noticeLimit:7, afterLogin:null, editing:false, preview:null,
    scheduleView:'week', date:crDate(new Date()), dateSchedule:null, dateError:null, musicSearch:'', musicGenre:'', musicBusy:false, musicJob:null, calendarBusy:false, weeklyFormOpen:false, quickDraft:null, lastInteraction:0, updateBusy:false, volumeBusy:false
  };
  const root = document.getElementById('root');
  const dialogRoot = document.getElementById('dialog-root');
  const html = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const nice = x => (x === null || x === undefined || x === '') ? t("No disponible") : html(x);
  let dFmt, tFmt, hFmt, weekdayFmt;
  function publishLanguage() {
    document.documentElement.lang=language;
    document.querySelector('meta[name="description"]')?.setAttribute('content',language==='en'?'RWS School Soundtrack · school bells control panel':'RWS School Soundtrack · control de avisos escolares');
    const locale=language==='en'?'en-US':'es-CR';
    dFmt=new Intl.DateTimeFormat(locale,{timeZone:TZ,day:'2-digit',month:'short',year:'numeric'});
    tFmt=new Intl.DateTimeFormat(locale,{timeZone:TZ,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    hFmt=new Intl.DateTimeFormat(locale,{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    weekdayFmt=new Intl.DateTimeFormat(locale,{timeZone:TZ,weekday:'long'});
    window.webkit?.messageHandlers?.rwsLanguage?.postMessage(language);
  }
  publishLanguage();
  function languageSwitch() {
    return `<fieldset class="language-switch" aria-label="${t('Idioma')}">
      ${['es','en'].map(value=>`<button type="button" data-language="${value}" lang="${value}"
        aria-label="${value==='es'?'Español':'English'}" aria-pressed="${language===value}"
        data-hint="${t('Cambiar idioma')} · ${value==='es'?'Español':'English'}">${value.toUpperCase()}</button>`).join('')}</fieldset>`;
  }
  function chooseLanguage(value) {
    if(!['es','en'].includes(value)||value===language)return;
    language=value;
    try{
      localStorage.setItem('rws.language',value);
      const url=new URL(window.location.href);
      if(url.searchParams.has('lang')){url.searchParams.set('lang',value);history.replaceState(null,'',url);}
    }catch{}
    publishLanguage();
    if(app.audioResult&&!app.audioTesting)app.audioResult='';
    if(app.musicJob&&!app.musicBusy)app.musicJob=null;
    app.error=null;
    stopPreview();
    render();
    if(DEMO){app.data=demoData();render();}
    root.querySelector(`[data-language="${value}"]`)?.focus({preventScroll:true});
  }
  function apiError(message, fallback='No se pudo completar la solicitud.') {
    if(language==='es')return message||fallback;
    if(message){
      const translated=t(message);
      if(translated!==message)return translated;
      const pinned=/^Esta canción está asignada a «(.*)»\. Elegí otra en Horarios antes de quitarla\.$/.exec(message);
      if(pinned)return t('Esta canción está asignada a «{block}». Elegí otra en Horarios antes de quitarla.',{block:pinned[1]});
      const status=/^(OAuth|Calendar) respondió (\d{3})$/.exec(message);
      if(status)return (status[1]==='Calendar'?'Google Calendar':'Google OAuth')+' returned HTTP '+status[2]+'.';
    }
    return t(fallback);
  }
  function crDate(d){const p=new Intl.DateTimeFormat('en-US',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);const v=Object.fromEntries(p.map(x=>[x.type,x.value]));return `${v.year}-${v.month}-${v.day}`}
  function addDays(s, n){const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
  function asDate(s){if(s===null||s===undefined||s==='')return null;const d=new Date(s);return Number.isNaN(d.getTime())?null:d}
  function clock(s){const d=asDate(s);return d?hFmt.format(d):'—'}
  function exactClock(s){const d=asDate(s);return d?tFmt.format(d):'—'}
  function day(s){const d=asDate(s);return d?dFmt.format(d):'—'}
  function fullTime(s){const d=asDate(s);return d?`${dFmt.format(d)} · ${tFmt.format(d)}`:'—'}
  function stateLabel(v){return ({scheduled:t("Programado"),pending:t("Por planificar"),retired:t("Retirado"),played:t("Reproducido"),skipped:t("Omitido"),cancelled:t("Cancelado"),missed:t("No ejecutado"),playing:t("Reproduciendo"),stopped:t("Detenido"),disabled:t("Desactivado"),ready:t("Disponible"),error:'Error',unavailable:t("No disponible"),synced:t("Sincronizado"),syncing:t("Sincronizando"),stale:t("Desactualizado"),closed:t("Cerrado"),active:t("Activo")}[v]||v||t("Desconocido"))}
  function chip(v){let cls=['cancelled','skipped','error','missed','unavailable'].includes(v)?'error':['stale','syncing'].includes(v)?'warning':v==='scheduled'?'neutral':'';return `<span class="chip ${cls}">${html(stateLabel(v))}</span>`}
  function sameOriginLink(url){try{const target=new URL(url,location.href);return target.origin===location.origin?target.pathname+target.search:''}catch{return ''}}
  function timeFromCR(date, hm){if(!/^\d{4}-\d\d-\d\d$/.test(date)||!/^\d\d:\d\d$/.test(hm))throw new Error(t("Fecha u hora inválida"));return `${date}T${hm}:00-06:00`}
  function isoCRFromDate(d){const ymd=crDate(d), hm=hFmt.format(d);return timeFromCR(ymd,hm)}
  function getHourDate(iso){if(!iso)return {date:crDate(new Date()),time:'08:00'};const d=asDate(iso);return d?{date:crDate(d),time:hFmt.format(d)}:{date:crDate(new Date()),time:'08:00'}}
  function cap(c){return app.data?.bootstrap?.capabilities?.includes(c)===true}
  function toast(s){const el=document.getElementById('toast');el.textContent=s;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),3900)}
  async function getJSON(path,{timeout=11000,...opts}={}){
    if(publicSite)throw Error(t("Datos de demostración."));
    const abort = new AbortController();const timer=setTimeout(()=>abort.abort(),timeout);
    try{
      const r=await fetch(API+path,{...opts,cache:'no-store',credentials:'same-origin',signal:abort.signal,headers:{Accept:'application/json','Accept-Language':language,...(opts.body?{'Content-Type':'application/json'}:{}),...(app.data?.bootstrap?.csrfToken?{'X-CSRF-Token':app.data.bootstrap.csrfToken}:{}),...(opts.headers||{})}});
      let body=null;try{body=await r.json()}catch{}
      if(!r.ok){const e=new Error(body?.error?.message?apiError(body.error.message):`${t("Error HTTP")} ${r.status}`);e.status=r.status;e.code=body?.error?.code;e.payload=body;throw e}
      if(!body || typeof body!=='object')throw new Error(t("El servidor no devolvió datos JSON válidos"));
      return body;
    }finally{clearTimeout(timer)}
  }
  function demoNowISO(date,time){return timeFromCR(date,time)}
  function noticesFor(iso,trackA,trackB){const t=new Date(iso).getTime();const durations=[18000,47000];return durations.map((ms,i)=>{const end=t-(i===0?300000:0);return {id:'demo-'+i,kind:i===0?'first':'second',status:'scheduled',playAt:new Date(end-ms).toISOString(),targetEndAt:new Date(end).toISOString(),estimatedDurationMs:ms,signatureId:'signature-01',trackId:i===0?trackA:trackB}})}
  function demoData(){
    const date=crDate(new Date());const next=addDays(date,1);const closedDate=addDays(date,3);
    const lib=[['track-14','La primavera','Antonio Vivaldi',t("Clásica")],['track-22','De Música Ligera','Soda Stereo',t("Rock en español")],['track-23','Punto guanacasteco',t("Música tradicional"),'Costa Rica'],['track-24','Golden','HUNTR/X',t("Internacional")],['track-25','Funkorama','Kevin MacLeod','Funk']].map((x,i)=>({id:x[0],title:x[1],artist:x[2],genre:x[3],status:'ready',provenance:t("Dato ficticio de demostración"),durationMs:90000,segments:[{id:'a',startMs:12000,durationMs:15000}],addedAt:timeFromCR(date,'07:30'),lastPlayedAt:i===2?null:timeFromCR(addDays(date,-(i+1)),'08:00')}));
    const occ=[{id:date+':morning-01',date,time:'08:00',ver:1},{id:date+':morning-02',date,time:'09:40',ver:1},{id:date+':morning-03',date,time:'11:20',ver:1},{id:next+':morning-01',date:next,time:'08:00',ver:1}].map((x,i)=>({id:x.id,version:x.ver,label:t("Inicio de clase"),targetStartAt:timeFromCR(x.date,x.time),status:'scheduled',source:'weekly',notices:noticesFor(timeFromCR(x.date,x.time),i%2===0?'track-14':'track-23',i%2===0?'track-22':'track-25')}));
    return {bootstrap:{apiVersion:1,serverTime:timeFromCR(date,'07:40'),timezone:TZ,user:{id:'demo-director',displayName:t("Dirección (demo)"),role:'operator'},system:{player:'ready',audioOutput:{name:t("Parlante escolar (ejemplo)"),available:true},calendar:{state:'synced',lastSyncAt:timeFromCR(date,'07:35')},library:{readyTracks:5,readySignatures:1}},capabilities:['occurrences.read','occurrences.act','library.read']},occurrences:{items:occ,timezone:TZ},schedule:{timezone:TZ,version:1,weekly:[{id:'morning-01',day:'monday',time:'08:00',label:t("Inicio de clase"),enabled:true},{id:'morning-02',day:'monday',time:'09:40',label:t("Inicio de clase"),enabled:true},{id:'morning-03',day:'monday',time:'11:20',label:t("Inicio de clase"),enabled:true}],dateOverrides:[{date:closedDate,kind:'closed',reason:t("Cierre de ejemplo (demostración)"),source:'google-calendar'}]},library:{items:lib},calendar:{state:'synced',calendarName:t("Calendario escolar (ejemplo)"),lastSyncAt:timeFromCR(date,'07:35'),nextCheckAt:timeFromCR(date,'07:50'),cachedThrough:addDays(date,30),appliedEvents:1,lastError:null},signatures:{items:[{id:'signature-01',title:t("Llamado escolar de ejemplo"),status:'ready'}]},logs:{items:[]}};
  }
  function data(){return app.data||{bootstrap:null,occurrences:{items:[]},schedule:{weekly:[],dateOverrides:[]},library:{items:[]},calendar:null,signatures:{items:[]},logs:{items:[]}}}
  function occurrencePath(date){return `/occurrences?from=${date}&to=${addDays(date,2)}`}
  async function load(){
    if(app.busy)return;app.busy=true;app.error=null;
    if(DEMO){app.data=demoData();app.lastLoad=new Date();app.busy=false;render();return}
    try{
      const boot=await getJSON('/bootstrap');
      if(boot.timezone!==TZ)throw new Error(t("La zona horaria del servidor no es America/Costa_Rica"));
      const today=crDate(new Date());
      const req=[['occurrences',occurrencePath(today)],['schedule','/schedule'],['library','/library'],['calendar','/calendar/status'],['signatures','/signatures'],['logs','/logs'],...(!boot.remote?[['update','/updates']]:[]),...(boot.capabilities?.includes('calendar.classify')?[['calendarEvents','/calendar/events']]:[])];
      const results=await Promise.allSettled(req.map(([,path])=>getJSON(path)));
      const parts={bootstrap:boot};const warnings=[];
      results.forEach((r,i)=>{if(r.status==='fulfilled')parts[req[i][0]]=r.value;else if(i<4)warnings.push(`${req[i][0]}: ${r.reason.message}`)});
      // No stale data is fabricated when an endpoint is absent.
      app.data=parts;app.occurrencesDay=parts.occurrences?today:null;app.error=warnings.length?`${t("Algunas secciones todavía no están disponibles:")} ${warnings.join(' · ')}`:null;app.lastLoad=new Date();
    }catch(e){app.error=e.status?e.message:t("No se pudo conectar al servicio de RWS.");app.data=null}
    finally{app.busy=false;if(app.page==='schedule'&&app.scheduleView==='date')await loadDate();else render()}
  }
  const buttonHints={
    calendar:"Vincular el calendario escolar, sincronizar y ver los cierres.",addSong:"Agregar música desde un archivo o un catálogo revisado.",removeSong:"Dejar de usar esta canción en la rotación.",restoreSong:"Volver a incluir esta canción en la rotación.",calendarSync:"Consultar ahora los eventos del calendario vinculado.",calendarConnect:"Vincular la cuenta de Google con permiso de lectura.",home:"Ver el próximo aviso de la escuela.",schedule:"Cargar el horario semanal y hacer cambios por fecha.",library:"Escuchar firmas y canciones, y ver qué sonó.",
    goDate:"Modificar un bloque o agregar uno que suene en una sola fecha.",saveWeek:"Guardar este bloque para todos los lunes a viernes.",addBlock:"Agregar un bloque en la vista de horario actual.",
    closure:"Marcar uno o varios días sin timbres, como feriados o vacaciones.",deleteClosure:"Volver a habilitar el horario de las fechas de este cierre.",
    stop:"Cortar lo que está sonando ahora en la Mac de la escuela. Los avisos futuros siguen programados.",
    login:"Ingresar para editar el horario y controlar el sonido de la escuela.",logout:"Salir de la administración en esta ventana.",refresh:"Consultar los datos actuales de la Mac.",
    editBlock:"Editar la hora, la firma o la canción de este bloque semanal.",editDate:"Cambiar este bloque solo en la fecha elegida.",
    skip:"Omitir los avisos pendientes de este bloque en esta fecha.",restore:"Restaurar los avisos pendientes de este bloque.",
    showMore:"Mostrar más bloques próximos.",previewBlockSignature:"Escuchar la firma seleccionada.",previewBlockSong:"Escuchar la canción seleccionada.",
    closeModal:"Cerrar esta ventana.",deleteBlock:"Quitar el bloque del horario semanal.",resetDate:"Recuperar el horario y los sonidos semanales para esta fecha.",
    deleteDate:"Quitar este bloque que se agregó solo para esta fecha.",weekView:"Ver los bloques que se repiten todas las semanas.",dateView:"Elegir un día y editar solo esa fecha.",
  };
  function applyButtonHints(parent) {
    for(const button of parent.querySelectorAll('button, summary')){
      if(button.closest('.add-block-menu,.account-menu'))continue;
      const key=button.dataset.act||button.dataset.page||button.dataset.occurAction||(button.dataset.editBlock?'editBlock':'');
      const hint=button.dataset.hint||t(buttonHints[key])||button.getAttribute('aria-label')||button.textContent.trim();
      if(hint)button.dataset.hint=hint;
    }
  }
  function linkButton(id,text,variant=''){return `<button type="button" class="btn ${variant}" data-act="${id}">${html(text)}</button>`}
  function pageTitle(title,desc,right=''){return `<div class="page-heading"><div><h1>${html(title)}</h1><p class="subtitle">${html(desc)}</p></div><div class="actions">${right}</div></div>`}
  function navigation(className) {
    return `<nav class="${className}" aria-label="${t("Principal")}">${pages.map(([page,label,icon]) => `<button type="button" data-page="${page}" class="nav-btn ${app.page===page?'active':''}" ${app.page===page?'aria-current="page"':''}><svg class="nav-ic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>${t(label)}</button>`).join('')}</nav>`;
  }
  function versionControls() {
    const boot=data().bootstrap;
    if(!boot||DEMO||boot.remote)return '';
    return `<div class="version-controls"><button type="button" class="version-label" data-page="updates" aria-label="${t("Detalles de la versión")}">v${html(boot.version)}</button>
      ${linkButton('checkUpdate',t("Buscar actualizaciones"),'compact flat')}${data().update?.available?'<span class="update-dot" aria-hidden="true"></span>':''}</div>`;
  }
  function sidebar() {
    return `<aside class="sidebar"><div class="brand"><div class="brandmark"><img src="./assets/rws-192.png" alt="" width="192" height="192"></div><div><b class="rws-name">REAL WORLD SCHOOL</b><small>School Soundtrack</small></div></div>${navigation('primary-nav')}<div class="sidebar-bottom">${versionControls()}</div></aside>`;
  }
  function publicLinks() {
    const credits = language==='en' ? './creditos/en.html' : './creditos/';
    const urls = [
      ['panel','Abrir el panel de la escuela'],
      ['downloads','Descargar para Mac'],
    ];
    const links = urls.map(([name,label])=>{
      const url=document.querySelector(`meta[name="rws-${name}"]`)?.content;
      return url ? `<a class="btn compact" href="${html(url)}">${t(label)}</a>` : '';
    }).join('');
    return `<div class="explain public-entry"><div><strong>${t("Demostración pública")}</strong><br>${t(links?"Los cambios de la demo no llegan a la escuela.":"Los cambios de la demo no llegan a la escuela. El acceso autorizado se habilitará desde aquí.")}</div>
      <div class="actions">${links}<a class="btn compact" href="${credits}">${t("Créditos e historial musical")}</a></div></div>`;
  }
  function headingTop() {
    const boot = data().bootstrap;
    const page = pages.find(row=>row[0]===app.page)?.[1] || extraPages[app.page] || t("Hoy");
    const account = publicSite ? '' : DEMO ? linkButton('demoSwitch',t("Salir de la demo"),'compact') :
      boot?.remote ? `<a class="btn compact" href="/cdn-cgi/access/logout">${t('Salir')}</a>` :
      boot?.user?.role==='admin' ? `<details class="account-menu"><summary class="btn compact">${t("Cuenta")}<span class="dropdown-chevron" aria-hidden="true"></span></summary>
      <div class="panel add-block-options">${linkButton('changePassword',t("Cambiar clave local"),'compact flat')}${linkButton('logout',t("Salir"),'compact flat')}</div></details>` :
      boot ? linkButton('login',t("Ingresar con clave"),'compact') : linkButton('refresh',t("Reconectar"),'compact');
    return `<div class="topbar"><div class="breadcrumb">Real World School <span aria-hidden="true">/</span> <span class="bread-strong">${t(page)}</span></div>
      <div class="top-right"><div class="currenttime" title="${t("Hora de Costa Rica")}">CR <span id="crclock">${tFmt.format(new Date())}</span></div>${languageSwitch()}${account}</div></div>
      ${publicSite?publicLinks():DEMO?`<div class="explain">${t("Datos de demostración.")}</div>`:''}
      ${app.error?`<div class="error-note" role="alert">${html(app.error)}</div>`:''}
      ${data().update?.available&&app.page!=='updates'?`<div class="update-banner"><strong>${html(t('Hay una versión nueva de RWS.'))}</strong>
        <button type="button" class="btn compact" data-page="updates">${html(t('Ver actualización'))}</button></div>`:''}`;
  }
  function occurrences(){return (data().occurrences?.items||[]).slice().sort((a,b)=>new Date(a.targetStartAt)-new Date(b.targetStartAt))}
  function track(id){return (data().library?.items||[]).find(t=>t.id===id)}
  function cueTitle(item) { return item.preset ? t(item.title) : item.title; }
  function signatureName(id) { const item=data().signatures?.items?.find(item=>item.id===id); return item?cueTitle(item):t('Firma predeterminada'); }
  function songName(id) { return data().library?.songs?.find(item=>item.id===id)?.title || (id?t("Canción no disponible"):t("Rotación automática")); }
  
  function noticeIsFuture(notice, now=Date.now()) {
    return ['pending','scheduled','unavailable','skipped'].includes(notice.status)&&
      Date.parse(notice.playAt||notice.targetEndAt)>now;
  }
  function occurrenceButton(occ,action,label,noticeKind) {
    return `<button type="button" class="btn compact" data-occur-action="${action}" data-id="${html(occ.id)}"
      ${noticeKind?`data-notice-kind="${noticeKind}" aria-label="${html(label+' · '+bellLabel(noticeKind))}"`:''}>${html(label)}</button>`;
  }
  function blockControl(occ) {
    if(!occ||occ.closed||!cap('occurrences.act'))return '';
    const upcoming=occ.notices.filter(n=>noticeIsFuture(n));
    if(!upcoming.length)return '';
    const skipped=occ.status==='skipped'||upcoming.every(notice=>notice.status==='skipped');
    return occurrenceButton(occ,skipped?'restore':'skip',t(skipped?"Restaurar bloque":"Omitir bloque"));
  }
  function noticeControl(occ,notice) {
    if(!occ||occ.closed||occ.status==='skipped'||!cap('occurrences.act'))return '';
    if(notice.status==='stopped'&&!DEMO&&!occ.noticeSkips?.[notice.kind])
      return occurrenceButton(occ,'replay',t("Volver a sonar"),notice.kind);
    if(!noticeIsFuture(notice))return '';
    const skipped=notice.status==='skipped';
    return occurrenceButton(occ,skipped?'restore':'skip',t(skipped?"Restaurar":"Omitir"),notice.kind);
  }
  function editTodayButton(occ) {
    if(DEMO||!occ||occ.closed||!canAddBlocks()||occ.notices.some(n=>n.status==='playing'))return '';
    if(Date.parse(occ.targetStartAt)<=Date.now())return '';
    return `<button class="btn compact flat" data-act="editTodayBlock" data-id="${html(occ.id)}">${t("Editar bloque")}</button>
      ${deleteBlockButton(occ.eventId||occ.id.slice(11),occ.date||crDate(asDate(occ.targetStartAt)),occ.label)}`;
  }
  function deleteBlockButton(id,date,label) {
    if(!canAddBlocks())return '';
    const name=t("Eliminar {name}",{name:displayBlockName(label)});
    return `<button type="button" class="btn compact block-trash" data-act="deleteBlockDirect" data-id="${html(id)}"
      data-date="${html(date||'')}" aria-label="${html(name)}" data-hint="${html(name)}">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5"/></svg></button>`;
  }
  function entry(occ) {
    const actionable=occ.notices.filter(n=>n.status!=='disabled');
    const status=actionable.length&&actionable.every(n=>n.status==='skipped')?'skipped':occ.status;
    const notices=(occ.notices||[]).map(n=>`<div class="notice ${n.kind==='first'?'first':'second'}"><div class="row-between">
      <strong>${html(bellLabel(n.kind))}</strong><div class="notice-actions">${chip(n.status)}${noticeControl(occ,n)}</div></div>
      ${n.status==='disabled'?'':`<small>${t("Empieza")} ${exactClock(n.playAt)} ${t("· Termina")} ${clock(n.targetEndAt)}</small>
      <small>${html(signatureName(n.signatureId))} · ${html(track(n.trackId)?.title||t("Música por asignar"))}</small>`}</div>`).join('');
    return `<article class="panel occur-card" data-block-card="${html(occ.id)}"><div class="occur-top"><div><h3>${html(displayBlockName(occ.label,occ.type))} · ${clock(occ.targetStartAt)}</h3>
      ${occ.oneOff?`<div class="occur-meta">${t("Solo esta fecha")}</div>`:''}</div><div class="notice-actions">${chip(status)}${editTodayButton(occ)}${blockControl(occ)}</div></div>
      <div class="notice-list">${notices}</div>
      ${DEMO&&cap('occurrences.act')?`<div class="actions">${occurrenceButton(occ,'move',t("Cambiar solo este día"))}</div>`:''}</article>`;
  }

  function bellLabel(kind) {
    return `${t("Aviso")} ${kind==='first'?'A':'B'}`;
  }
  function bellBlock(label,time) {
    return time?`${label} · ${clock(time)}`:label;
  }
  function todayNotices(items=occurrences()) {
    return items.flatMap(item=>(item.notices||[]).map(notice=>({item,notice})));
  }
  function todayCard() {
    const boot=data().bootstrap;
    const current=Date.now();
    const today=crDate(new Date());
    const notices=todayNotices();
    const response=data().occurrences;
    const playing=response&&Object.hasOwn(response,'playback')?response.playback:
      notices.find(({notice})=>notice.status==='playing')?.notice;
    const candidates=notices.filter(({item,notice})=>!item.closed&&noticeIsFuture(notice,current)&&
      crDate(asDate(item.targetStartAt))===today)
      .sort((a,b)=>Date.parse(a.notice.playAt||a.notice.targetEndAt)-Date.parse(b.notice.playAt||b.notice.targetEndAt));
    const next=candidates.find(({notice})=>notice.status!=='skipped');
    const activeItem=playing?notices.find(({notice})=>notice.id===playing.id)?.item:null;
    const pinned=candidates.find(({item})=>item.id===app.pinnedBlock);
    const selected=pinned||next||candidates[0];
    const featured=playing||selected?.notice;
    const block=playing?activeItem:selected?.item;
    if(featured){
      const label=displayBlockName(featured.blockLabel||block?.label||t("Inicio de clase"),block?.type);
      const blockTime=featured.blockStartAt||block?.targetStartAt;
      const blockDate=blockTime&&crDate(asDate(blockTime));
      const context=`${bellBlock(label,blockTime)}${blockDate&&blockDate!==today?' · '+day(blockTime):''}`;
      const currentId=playing?.id||next?.notice.id;
      const song=track(featured.trackId)?.title;
      const listen=!DEMO&&!playing&&cap('occurrences.act')&&next?.item.id===block?.id&&next?.notice.status==='scheduled';
      const previewId=listen?encodeURIComponent(block.id):'';
      const previewLabel=listen?bellLabel(next.notice.kind):'';
      const preview=listen?`<button type="button" class="btn compact next-preview" data-act="noticePreview" data-id="${previewId}"
        data-kind="${next.notice.kind}" data-label="${html(previewLabel)}">
        <span aria-hidden="true">▶</span> ${html(t("Escuchar {bell}",{bell:previewLabel}))}</button>`:'';
      const sequence=(block?.notices||[featured]).map(notice=>{
        const currentBell=notice.id===currentId;
        const title=track(notice.trackId)?.title;
        const timing=notice.manualReplay?t("Repetición manual"):notice.playAt?t("Empieza a las {start} · final previsto a las {end}",{
          start:exactClock(notice.playAt),end:clock(notice.targetEndAt),
        }):notice.targetEndAt?t("Final previsto a las {end}",{end:clock(notice.targetEndAt)}):'';
        return `<li ${currentBell?'aria-current="step"':''}><div class="row-between">
          <strong>${html(bellLabel(notice.kind))}</strong><div class="notice-actions">
          ${currentBell&&['playing','scheduled'].includes(notice.status)?`<span class="chip neutral">${playing?t("Sonando ahora"):t("Siguiente")}</span>`:chip(notice.status)}
          ${noticeControl(block,notice)}</div></div>
          ${timing?`<small>${html(timing)}</small>`:''}
          ${title&&title!==song?`<small>${html(title)}</small>`:''}</li>`;
      }).join('');
      const kicker=playing?t("Sonando ahora"):block?.id===next?.item.id?t("Próximo aviso"):t("Bloque de hoy");
      return `<div class="row-between today-block-top"><p class="section-sub today-kicker">${kicker}</p><div class="notice-actions">${preview}${editTodayButton(block)}${blockControl(block)}</div></div>
        <h2>${html(context)}</h2>${song?`<p class="today-context">${html(song)}</p>`:''}
        <ol class="today-sequence" aria-label="${t("Avisos del bloque")}">${sequence}</ol>
        ${playing&&cap('audio.stop')?`<button type="button" class="btn danger" data-act="stop" data-id="${html(playing.id)}">${t("Detener este aviso")}</button>`:''}`;
    }
    const localClosure=(data().schedule?.closures||[]).find(item=>item.from<=today&&item.to>=today);
    const calendarClosure=(data().schedule?.dateOverrides||[]).find(item=>item.kind==='closed'&&item.date===today);
    const hasSchedule=!!(occurrences().length||data().schedule?.weekly?.length||data().schedule?.dateOverrides?.some(item=>item.kind==='special'));
    const heading=localClosure||calendarClosure?t("Hoy no hay timbres"):!boot?t("Buscando el servicio de RWS…"):!hasSchedule?t("Sin horario cargado"):t("No quedan avisos programados para hoy");
    const explanation=(localClosure||calendarClosure)?.reason||(!hasSchedule&&boot?t("Agregá un bloque para programar los avisos de la escuela."):'');
    return `<h2>${html(heading)}</h2>${explanation?`<p class="section-sub">${html(explanation)}</p>`:''}`;
  }
  let renderedTodayCard='';
  function canAddBlocks() {
    const boot=data().bootstrap;
    return !DEMO&&!!boot&&(!boot.remote||cap('schedule.write'));
  }
  function addBlockMenu(){
    return `<details class="add-block-menu"><summary class="btn primary compact"><span>${t("Agregar bloque")}</span><span aria-hidden="true" class="dropdown-chevron"></span></summary>
      <div class="panel add-block-options">
        ${linkButton('addToday',t("Hoy"),'compact flat')}
        ${linkButton('addSchedule',t("Horarios"),'compact flat')}
      </div></details>`;
  }
  function todayBlocks() {
    const now=new Date(), today=crDate(now);
    const blocks=occurrences().filter(item=>!item.closed&&crDate(asDate(item.targetStartAt))===today);
    const future=blocks.filter(item=>Date.parse(item.targetStartAt)>now.getTime());
    const stopped=blocks.filter(item=>Date.parse(item.targetStartAt)<=now.getTime()&&
      item.notices.some(n=>n.status==='stopped')&&cap('occurrences.act'));
    return `${future.length?`<section class="upcoming-list"><h2 class="section-title">${t("Próximos bloques de hoy")}</h2>${future.slice(0,app.noticeLimit).map(entry).join('')}
      ${future.length>app.noticeLimit?linkButton('showMore',t("Ver más"),'compact'):''}</section>`:''}
      ${stopped.length?`<section class="upcoming-list"><h2 class="section-title">${t("Avisos detenidos hoy")}</h2>${stopped.map(entry).join('')}</section>`:''}`;
  }
  function upcoming() {
    const boot=data().bootstrap;
    renderedTodayCard=todayCard();
    const shortcuts=boot&&!DEMO?`${volumeControls()}${canAddBlocks()?addBlockMenu():''}`:'';
    return `${pageTitle(t("Hoy"),t("Avisos de la escuela"),shortcuts)}
      <section class="panel panel-pad next-notice"><div id="today-status" aria-live="polite">${renderedTodayCard}</div></section>
      <div id="today-blocks">${todayBlocks()}</div>`;
  }
  async function refreshToday(){
    if(app.page!=='home'||document.visibilityState!=='visible'||dialogRoot.firstChild||app.busy||app.refreshingToday||!data().bootstrap)return;
    const now=new Date(), today=crDate(now);
    if(app.occurrencesDay!==today&&app.occurrencesDay!==null){await load();return}
    const snapshot=app.data;
    const due=isBellPreview(app.preview?.button)||todayNotices().some(({notice})=>{
      if(notice.status==='playing'||notice.status==='pending'&&Date.parse(notice.targetEndAt)>now.getTime())return true;
      const until=Date.parse(notice.playAt)-now.getTime();
      return notice.status==='scheduled'&&until>=-15000&&until<=3000;
    });
    if(!snapshot.occurrences?.playback&&!due&&now.getTime()-app.lastTodayPoll<8000)return;
    app.lastTodayPoll=now.getTime();
    app.refreshingToday=true;
    try {
      const result=await getJSON(occurrencePath(today),{timeout:5500});
      if(app.data!==snapshot)return;
      if(app.busy||app.page!=='home')return;
      const changed=JSON.stringify(snapshot.occurrences?.items)!==JSON.stringify(result.items);
      snapshot.occurrences=result;
      if(isBellPreview(app.preview?.button)&&timedBellNearby()&&!app.preview.audio.paused)stopPreview();
      const list=document.getElementById('today-blocks');
      if(changed&&list&&!list.contains(document.activeElement)&&!dialogRoot.firstChild){
        list.innerHTML=todayBlocks();
        applyButtonHints(list);
      }
      const status=document.getElementById('today-status');
      if(!status||dialogRoot.firstChild)return;
      const nextCard=todayCard();
      if(nextCard===renderedTodayCard)return;
      const focused=status.contains(document.activeElement);
      if(app.preview&&status.contains(app.preview.button))stopPreview();
      status.innerHTML=renderedTodayCard=nextCard;
      applyButtonHints(status);
      if(focused){
        const nextButton=status.querySelector('button');
        if(nextButton)nextButton.focus({preventScroll:true});
      }
    }catch{}finally{app.refreshingToday=false}
  }

  function keyValue(k,v){return `<div class="kv"><span class="hint">${html(k)}</span><strong style="font-size:12px;text-align:right">${nice(v)}</strong></div>`}

  const defaultDays=Object.keys(weekdayLabels).slice(0,5);
  function timeSelect(time='08:00') {
    const [hour,minutes]=time.split(':').map(Number);
    const format=n=>String(n).padStart(2,'0');
    const options=(length,start,current)=>Array.from({length},(_,i)=>i+start).map(n=>
      `<option value="${n}" ${n===current?'selected':''}>${format(n)}</option>`).join('');
    return `<fieldset class="bell-time" data-time-picker><legend class="field-label">${t("Hora · Costa Rica")}</legend><div class="bell-time-controls">
      <label><span class="sr-only">${t("Hora")}</span><select class="field" name="bellHour">${options(12,1,hour%12||12)}</select></label>
      <span class="bell-time-colon" aria-hidden="true">:</span>
      <label><span class="sr-only">${t("Minutos")}</span><select class="field" name="bellMinute">${options(60,0,minutes)}</select></label>
      <div class="period-switch" aria-label="${t("Momento del día")}">${['AM','PM'].map((value,index)=>
        `<label><input type="radio" name="bellPeriod" value="${value}" ${Number(hour>=12)===index?'checked':''}><span>${value}</span></label>`).join('')}</div></div></fieldset>`;
  }
  function timeValue(fields){
    const hour=Number(fields.get('bellHour'))%12+(fields.get('bellPeriod')==='PM'?12:0);
    return [hour,fields.get('bellMinute')].map(value=>String(value).padStart(2,'0')).join(':');
  }
  function setTime(form,time) {
    const [hour,minutes]=time.split(':').map(Number);
    form.elements.bellHour.value=String(hour%12||12);
    form.elements.bellMinute.value=String(minutes);
    form.elements.bellPeriod.value=hour>=12?'PM':'AM';
  }
  function suggestedTime(type,date){
    const time=blockTypes[type].time;
    if(date!==crDate(new Date())||Date.parse(timeFromCR(date,time))>Date.now())return time;
    const next=new Date(Math.ceil((Date.now()+6*60000)/(15*60000))*15*60000);
    return crDate(next)===date?clock(next):'23:59';
  }
  function updateBlockFields(form,field){
    if(field.name.startsWith('bell'))form.dataset.timePicked='true';
    if(field.name!=='type')return;
    const label=form.elements.label, defaults=blockTypes[field.value];
    if(!label.value||Object.values(blockTypes).some(item=>isDefaultLabel(label.value,item.label)))label.value=t(defaults.label);
    if(form.dataset.id)return;
    if(!form.dataset.timePicked)setTime(form,suggestedTime(field.value,form.dataset.date));
    if(form.elements.signatureId&&!form.dataset.signaturePicked)form.elements.signatureId.value=defaults.signature;
  }
  function isDefaultLabel(value, key) {
    return value===key || value===RWSI18n.translate('en',key);
  }
  function displayBlockName(label,type){
    const defaults=blockTypes[type];
    if(defaults&&isDefaultLabel(label,defaults.label))return t(defaults.label);
    return label==='Inicio de clase'?t(label):label;
  }
  function savedLabel(value,type){
    const label=String(value||'').trim(), fallback=blockTypes[type].label;
    return !label||label===t(fallback)?fallback:label;
  }
  const bellKinds=['first','second'];
  function bellRule(options,kind) {
    return options?.[kind]||{enabled:true,endBeforeMinutes:kind==='first'?5:0};
  }
  function bellEnd(time,minutes) {
    const [hours,mins]=time.split(':').map(Number);
    const end=hours*60+mins-minutes;
    const safe=(end+1440)%1440;
    const value=[Math.floor(safe/60),safe%60].map(n=>String(n).padStart(2,'0')).join(':');
    return end<0?t("{time} del día anterior",{time:value}):value;
  }
  function bellSummary(time,options) {
    const slots=bellKinds.filter(kind=>bellRule(options,kind).enabled).map(kind=>
      `${bellLabel(kind)} ${bellEnd(time,bellRule(options,kind).endBeforeMinutes)}`);
    return slots.length?`${t("Final previsto")} · ${slots.join(' · ')}`:t("Sin avisos en este bloque");
  }
  function bellOptionsFields(time,options) {
    return `<fieldset class="bell-options"><legend class="field-label">${t("Avisos del bloque")}</legend>
      <p class="hint">${t("Los dos avisos usan la misma canción, con fragmentos distintos. RWS calcula cuándo empezar según la duración del aviso.")}</p>
      ${bellKinds.map(kind=>{
        const rule=bellRule(options,kind);
        return `<div class="bell-option"><label class="bell-toggle"><input type="checkbox" name="notice-${kind}-enabled" ${rule.enabled?'checked':''}> ${html(bellLabel(kind))}</label>
          <label class="bell-minutes"><span>${t("Minutos antes para terminar")}</span><input type="number" class="field" name="notice-${kind}-minutes" min="0" max="60" step="1" required value="${html(rule.endBeforeMinutes)}" ${rule.enabled?'':'disabled'}></label>
          <output data-bell-end="${kind}">${html(rule.enabled?t("Termina a las {time}",{time:bellEnd(time,rule.endBeforeMinutes)}):t("Desactivado"))}</output></div>`;
      }).join('')}
      <p class="hint">${t("0 hace que el aviso termine a la hora del bloque.")}</p></fieldset>`;
  }
  function readBellOptions(form) {
    return Object.fromEntries(bellKinds.map(kind=>[kind,{
      enabled:form.elements.namedItem(`notice-${kind}-enabled`).checked,
      endBeforeMinutes:Number(form.elements.namedItem(`notice-${kind}-minutes`).value),
    }]));
  }
  function updateBellPreview(form) {
    const time=timeValue(new FormData(form));
    const options=readBellOptions(form);
    for(const kind of bellKinds){
      const rule=options[kind],input=form.elements.namedItem(`notice-${kind}-minutes`);
      input.disabled=!rule.enabled;
      form.querySelector(`[data-bell-end="${kind}"]`).textContent=rule.enabled&&input.validity.valid?
        t("Termina a las {time}",{time:bellEnd(time,rule.endBeforeMinutes)}):rule.enabled?'—':t("Desactivado");
    }
  }
  function rememberQuickDraft(form){
    const fields=new FormData(form), type=fields.get('type'), label=String(fields.get('label'));
    app.quickDraft={type,time:timeValue(fields),label,defaultLabel:isDefaultLabel(label,blockTypes[type].label),
      timePicked:form.dataset.timePicked==='true',bellOptions:readBellOptions(form),
      optionsOpen:form.querySelector('.quick-bells').open};
  }
  function quickForm() {
    const draft=app.quickDraft||{type:'class',time:blockTypes.class.time,defaultLabel:true};
    const label=draft.defaultLabel?t(blockTypes[draft.type].label):draft.label;
    return `<form id="quick-week" class="quick-schedule" data-version="${html(data().schedule?.version||1)}"
      ${draft.timePicked?'data-time-picked="true"':''}>
      ${timeSelect(draft.time)}
      <label><span class="field-label">${t("Momento")}</span><select class="field" name="type">${Object.entries(blockTypes).map(([key,item])=>`<option value="${key}" ${key===draft.type?'selected':''}>${html(t(item.label))}</option>`).join('')}</select></label>
      <label><span class="field-label">${t("Nombre (opcional)")}</span><input class="field" name="label" maxlength="80" value="${html(label)}"></label>
      <div class="actions quick-week-actions"><button class="btn primary compact" type="submit" data-hint="${t(buttonHints.saveWeek)}">${t("Guardar bloque")}</button>
      ${linkButton('cancelWeekly',t("Cancelar"),'compact')}</div>
      <details class="quick-bells" ${draft.optionsOpen?'open':''}><summary>${t("Configurar avisos A y B")}</summary>${bellOptionsFields(draft.time,draft.bellOptions)}</details>
      <p class="hint form-message" role="status" data-block-message></p>
    </form>`;
  }
  function scheduleTabs() {
    return `<div class="schedule-tabs" aria-label="${t("Vista de horarios")}">
      <button type="button" class="btn ${app.scheduleView==='week'?'primary':''}" aria-pressed="${app.scheduleView==='week'}" data-act="weekView">${t("Semanal")}</button>
      ${DEMO?'':`<button type="button" class="btn ${app.scheduleView==='date'?'primary':''}" aria-pressed="${app.scheduleView==='date'}" data-act="dateView">${t("Por fecha")}</button>`}</div>`;
  }
  function weekly() {
    const blocks=data().schedule?.blocks||[];
    const rows=blocks.map(block=>`<article class="schedule-row">
      <strong class="schedule-time">${html(block.time)}</strong><div><h3>${html(displayBlockName(block.label,block.type))}</h3>
      <p class="item-sub">${html(t(blockTypes[block.type]?.label || 'Otro momento'))} · ${html(defaultDays.every(d=>block.days.includes(d))&&block.days.length===5?t("Lunes a viernes"):block.days.map(day=>t(weekdayLabels[day])).join(' · '))}</p>
      <p class="item-sub">${html(signatureName(block.signatureId))} · ${html(songName(block.songId))}</p>
      <p class="item-sub">${html(bellSummary(block.time,block.bellOptions))}</p></div>
      <div class="actions schedule-row-actions"><button type="button" class="btn compact" data-edit-block="${html(block.id)}">${t("Editar")}<span class="sr-only"> ${html(displayBlockName(block.label,block.type))}</span></button>
      ${deleteBlockButton(block.id,null,block.label)}</div></article>`).join('');
    const dateUnavailable=app.scheduleView==='date'&&(!app.dateSchedule||app.dateSchedule.closed||app.dateError);
    const add=canAddBlocks()?`<button type="button" class="btn primary compact" data-act="addBlock" ${dateUnavailable?'disabled':''}>${t("Agregar bloque")}</button>`:'';
    return `${pageTitle(t("Horarios"),t("Hora de Costa Rica"),add)}${scheduleTabs()}
      ${app.scheduleView==='date'?datePage():`<section class="panel panel-pad"><h2 class="section-title">${t("Lunes a viernes")}</h2>
      ${canAddBlocks()&&app.weeklyFormOpen?quickForm():''}${rows||`<p class="empty">${t("Todavía no hay bloques semanales.")}</p>`}</section>`}`;
  }

  function datePage() {
    const schedule=app.dateSchedule;
    const closures=(data().schedule?.closures||[]).filter(item=>item.to>=crDate(new Date()));
    const calendarClosures=(data().schedule?.dateOverrides||[]).filter(item=>item.kind==='closed'&&item.date>=crDate(new Date()));
    const rows=schedule?.items.map(block=>`<article class="schedule-row"><strong class="schedule-time">${html(block.start)}</strong>
      <div><h3>${html(displayBlockName(block.label,block.type))}</h3><p class="item-sub">${html(signatureName(block.signatureId))} · ${html(songName(block.songId))}${block.oneOff?t(" · Solo este día"):block.dayEdited?t(" · Cambio por fecha"):''}${block.skipped?t(" · Omitido"):''}</p>
      <p class="item-sub">${html(bellSummary(block.start,block.bellOptions))}</p></div>
      <div class="actions schedule-row-actions"><button class="btn compact" type="button" data-act="editDate" data-id="${html(block.id)}">${t("Editar")}</button>
      ${deleteBlockButton(block.id,schedule.date,block.label)}</div></article>`).join('');
    return `<section class="panel panel-pad"><div class="date-controls"><label><span class="field-label">${t("Elegí el día")}</span>
      <input id="schedule-date" class="field" type="date" value="${html(app.date)}"></label></div>
      ${app.dateError?`<p class="error-note">${html(app.dateError)}</p>`:!schedule?`<p class="hint">${t("Cargando el día…")}</p>`:schedule.closed?`<p class="empty"><strong>${t("Sin timbres este día.")}</strong> ${html(schedule.reason||t("Cierre escolar"))}</p>`:rows||`<p class="empty">${t("Todavía no hay bloques para este día.")}</p>`}</section>
      <section class="panel panel-pad secondary-panel"><div class="section-top closures-heading"><h2 class="section-title">${t("Feriados y vacaciones")}</h2>
      ${canAddBlocks()?linkButton('closure',t("Marcar feriado o vacaciones"),'compact'):''}</div>
      ${!calendarClosures.length&&!closures.length?`<p class="hint">${t("Todavía no hay cierres próximos.")}</p>`:''}
      ${closures.map(item=>`<div class="item row-between"><span><strong>${html(item.reason)}</strong><br>${day(item.from+'T12:00:00-06:00')}${item.from===item.to?'':t(" al ")+day(item.to+'T12:00:00-06:00')}</span><button class="btn compact" type="button" data-act="deleteClosure" data-id="${html(item.id)}">${t("Quitar cierre")}</button></div>`).join('')}
      ${calendarClosures.map(item=>`<div class="item"><strong>${html(item.reason||t("Cierre escolar"))}</strong> · ${day(item.date+'T12:00:00-06:00')}${item.source==='google-calendar'?' · Google Calendar':''}</div>`).join('')}
      ${!['synced','stale'].includes(data().calendar?.state)?`<p class="hint">${t("Google Calendar todavía no está conectado. Los cierres que marques acá se guardan en esta Mac.")}</p>`:''}</section>`;
  }
  async function loadDate() {
    const date=app.date;
    if(app.dateSchedule?.date!==date)app.dateSchedule=null;
    app.dateError=null;
    render();
    try {
      const result=await getJSON('/schedule/date?date='+encodeURIComponent(date));
      if(date===app.date)app.dateSchedule=result;
    } catch(error) {
      if(date===app.date){app.dateSchedule=null;app.dateError=error.message}
    }
    if(app.page==='schedule'&&app.scheduleView==='date'&&date===app.date)render();
  }
  async function showDate(date=app.date, focusDate=false){
    app.date=date;
    app.scheduleView='date';
    await showPage('schedule');
    if(focusDate&&app.page==='schedule'&&app.scheduleView==='date'&&app.date===date)
      root.querySelector('#schedule-date')?.focus();
  }
  function showWeeklyForm() {
    app.scheduleView='week';
    app.weeklyFormOpen=true;
    showPage('schedule');
    root.querySelector('#quick-week select')?.focus();
  }
  function canEdit(next) {
    return requireCapability('schedule.write',next,t("Ingresá con tu clave para editar el horario."));
  }
  async function quickSave(form) {
    if(app.editing||!form.reportValidity())return;
    const fields=new FormData(form);
    const type=fields.get('type');
    const defaults=blockTypes[type];
    const input={action:'create',expectedVersion:data().schedule?.version||1,block:{
      type,time:timeValue(fields),label:savedLabel(fields.get('label'),type),days:defaultDays,
      signatureId:defaults.signature||null,songId:null,bellOptions:readBellOptions(form),
    }};
    rememberQuickDraft(form);
    if(!canEdit(()=>document.querySelector('#quick-week button[type="submit"]')?.focus()))return;
    const message=form.querySelector('[data-block-message]');
    app.editing=true;
    message.textContent=t("Guardando…");
    try {
      app.data.schedule=await getJSON('/schedule/blocks',{method:'POST',body:JSON.stringify(input)});
      app.quickDraft=null;
      app.weeklyFormOpen=false;
      await load();
      toast(t("Bloque agregado de lunes a viernes."));
    } catch(error){
      if(error.code==='SCHEDULE_CONFLICT'){await load();toast(error.message)}
      else message.textContent=error.message;
    } finally {app.editing=false}
  }
  async function openTodayBlock(occurrenceId) {
    if(!canEdit(()=>openTodayBlock(occurrenceId)))return;
    const occurrence=occurrenceId?occurrences().find(item=>item.id===occurrenceId):null;
    const date=crDate(new Date());
    if(occurrenceId&&(!occurrence||(occurrence.date||occurrence.id.slice(0,10))!==date)){
      toast(t("Ese bloque ya no está en el horario."));return;
    }
    try{
      const schedule=await getJSON('/schedule/date?date='+encodeURIComponent(date));
      if(app.page!=='home'||dialogRoot.firstChild)return;
      if(schedule.closed){toast(t("Hoy no hay timbres"));return}
      app.dateSchedule=schedule;
      openBlock(occurrence?.eventId||occurrence?.id.slice(11)||null,date);
    }catch(error){toast(error.message)}
  }
  async function openDeleteBlock(id,date){
    if(!canEdit(()=>openDeleteBlock(id,date)))return;
    const page=app.page;
    try{
      const schedule=date?await getJSON('/schedule/date?date='+encodeURIComponent(date)):data().schedule;
      if(app.page!==page||dialogRoot.firstChild)return;
      const block=(date?schedule.items:schedule?.blocks)?.find(item=>item.id===id);
      if(!block){toast(t("Ese bloque ya no está en el horario."));return}
      modal(`<h2 id="modal-title">${t("¿Eliminar este bloque?")}</h2>
        <p><strong>${html(displayBlockName(block.label,block.type))} · ${html(block.start||block.time)}</strong></p>
        <p class="hint">${date?html(t("Solo se eliminará el bloque del {date}.",{date:day(date+'T12:00:00-06:00')})):
          t("Se eliminarán todas sus repeticiones del horario semanal.")}</p>
        <form id="block-form" data-delete="true" data-id="${html(id)}" data-date="${html(date||'')}"
          data-version="${schedule.version}" data-occurrence-version="${block.occurrenceVersion||''}">
          <p class="hint form-message" role="status" data-block-message></p>
          <div class="form-actions">${linkButton('closeModal',t("Cancelar"))}<button type="submit" class="btn danger">${t("Eliminar bloque")}</button></div>
        </form>`);
      dialogRoot.querySelector('[data-act="closeModal"]')?.focus();
    }catch(error){toast(error.message)}
  }
  function openBlock(id, date=null) {
    if(!canEdit(()=>openBlock(id,date)))return;
    const saved=date?app.dateSchedule?.items?.find(item=>item.id===id):data().schedule?.blocks?.find(item=>item.id===id);
    if (id&&!saved) { toast(t("Ese bloque ya no está en el horario.")); return; }
    const block=(saved?{...saved,time:saved.time||saved.start}:null)||{label:t("Clase"),time:suggestedTime('class',date),type:'class',days:Object.keys(weekdayLabels).slice(0,5),signatureId:'rws:horn-call',songId:null};
    const signatures=data().signatures?.items||[];
    const songs=data().library?.songs||[];
    const option=(value,label,selected)=>`<option value="${html(value)}" ${value===selected?'selected':''}>${html(label)}</option>`;
    modal(`<h2 id="modal-title">${saved?t("Editar bloque"):t("Agregar bloque")}</h2>${date?`<p class="hint">${t("Solo el")} ${day(date+'T12:00:00-06:00')}</p>`:''}
      <form id="block-form" data-id="${html(id||'')}" data-date="${html(date||'')}" data-version="${html((date?app.dateSchedule?.version:data().schedule?.version)||1)}"
        data-occurrence-version="${html(saved?.occurrenceVersion||'')}">
      <div class="formgrid"><label><span class="field-label">${t("Tipo de momento")}</span><select name="type" class="field">${Object.entries(blockTypes).map(([key,value])=>option(key,t(value.label),block.type)).join('')}</select></label>
      ${timeSelect(block.time)}</div>
      <label><span class="field-label">${t("Nombre")}</span><input required name="label" class="field" maxlength="80" value="${html(displayBlockName(block.label,block.type))}"></label>
      ${date?'':`<details class="custom-days"><summary>${t("Días de la semana ·")} ${defaultDays.every(d=>block.days.includes(d))&&block.days.length===5?t("Lunes a viernes"):html(block.days.map(d=>t(weekdayLabels[d])).join(' · '))}</summary><fieldset class="block-days"><legend class="sr-only">${t("Repetir cada semana")}</legend><div>
      ${Object.entries(weekdayLabels).map(([key,value])=>`<label><input type="checkbox" name="days" value="${key}" ${block.days.includes(key)?'checked':''}>${t(value)}</label>`).join('')}</div></fieldset></details>`}
      <div class="formgrid"><div><label><span class="field-label">${t("Firma sonora")}</span><select name="signatureId" class="field">${option('',t("Predeterminada"),block.signatureId||'')}
      ${block.signatureId&&!signatures.some(item=>item.id===block.signatureId)?option(block.signatureId,t("Firma no disponible"),block.signatureId):''}
      ${signatures.map(item=>option(item.id,cueTitle(item),block.signatureId)).join('')}</select></label><button class="btn compact" type="button" data-act="previewBlockSignature">${t("Escuchar firma")}</button></div>
      <div><label><span class="field-label">${t("Canción")}</span><select name="songId" class="field">${option('',t("Rotación automática"),block.songId||'')}
      ${block.songId&&!songs.some(song=>song.id===block.songId)?option(block.songId,t("Canción no disponible"),block.songId):''}
      ${songs.map(song=>option(song.id,`${song.title}${song.artist?' · '+song.artist:''}`,block.songId)).join('')}</select></label><button class="btn compact" type="button" data-act="previewBlockSong">${t("Escuchar canción")}</button></div></div>
      ${bellOptionsFields(block.time,block.bellOptions)}
      <p class="hint form-message" role="status" data-block-message></p>
      <div class="form-actions">${saved?.dayEdited?linkButton('resetDate',t("Volver al horario semanal")):''}
      <button type="button" class="btn" data-act="closeModal">${t("Cancelar")}</button><button type="submit" class="btn primary">${t("Guardar bloque")}</button></div></form>`);
  }

  async function saveBlock(form, action=null) {
    if (app.editing) return;
    const {id,date}=form.dataset;
    const fields=new FormData(form);
    const message=form.querySelector('[data-block-message]');
    const payload={expectedVersion:Number(form.dataset.version),action:action||(id?'update':'create'),id:id||undefined,...(date?{date}:{})};
    if(form.dataset.occurrenceVersion)payload.expectedOccurrenceVersion=Number(form.dataset.occurrenceVersion);
    if (!action) {
      payload.block={type:fields.get('type'),label:savedLabel(fields.get('label'),fields.get('type')),time:timeValue(fields),days:fields.getAll('days'),signatureId:fields.get('signatureId')||null,songId:fields.get('songId')||null,bellOptions:readBellOptions(form)};
      if (!date&&!payload.block.days.length) { message.textContent=t("Elegí al menos un día."); return; }
      if (!form.reportValidity()) return;
    }
    app.editing=true;
    message.textContent=t("Guardando…");
    try {
      const schedule=await getJSON(date?'/schedule/date':'/schedule/blocks',{method:'POST',body:JSON.stringify(payload)});
      if(date)app.dateSchedule=schedule;else app.data.schedule=schedule;
      closeModal();
      await load();
      toast(action==='delete'?t("Bloque eliminado."):date?t("Cambio aplicado solo a esta fecha."):t("Bloque guardado."));
    } catch(e) {
      if (e.code==='SCHEDULE_CONFLICT') {
        closeModal();
        await load();
        toast(e.message);
      } else message.textContent=e.message;
    } finally { app.editing=false; }
  }

  function openClosure() {
    if(!canEdit(openClosure))return;
    modal(`<h2 id="modal-title">${t("Feriado o vacaciones")}</h2><p class="hint">${t("Se suspenden los timbres de todas las fechas del intervalo.")}</p>
      <form id="closure-form"><div class="formgrid">
      <label><span class="field-label">${t("Desde")}</span><input required type="date" name="from" class="field" value="${html(app.date)}"></label>
      <label><span class="field-label">${t("Hasta (inclusive)")}</span><input required type="date" name="to" class="field" value="${html(app.date)}"></label></div>
      <label><span class="field-label">${t("Motivo")}</span><input class="field" name="reason" required maxlength="80" placeholder="${t("Ej. Vacaciones")}"></label>
      <p class="hint form-message" role="status" data-block-message></p><div class="form-actions">
      ${linkButton('closeModal',t("Cancelar"))}<button class="btn primary" type="submit" data-hint="${t("Guardar los días sin timbres.")}">${t("Guardar cierre")}</button></div></form>`);
  }

  async function saveClosure(form,id) {
    if(app.editing||!canEdit(()=>id?saveClosure(null,id):openClosure()))return;
    if(id&&!window.confirm(t("¿Quitar este cierre y recuperar los timbres del horario?")))return;
    const fields=form?Object.fromEntries(new FormData(form)):{};
    const version=data().schedule?.version||1;
    app.editing=true;
    try {
      app.data.schedule=await getJSON('/schedule/closures',{method:'POST',body:JSON.stringify({
        ...fields,id,expectedVersion:version,action:id?'delete':'create',
      })});
      closeModal();
      await load();
      toast(id?t("Cierre quitado."):t("Cierre guardado."));
    } catch(error){
      if(error.code==='SCHEDULE_CONFLICT'){closeModal();await load();toast(error.message)}
      else if(form)form.querySelector('[data-block-message]').textContent=error.message;
      else toast(error.message);
    } finally {app.editing=false}
  }

  function previewButtonState(button,playing) {
    if(isBellPreview(button)){
      const full=button.dataset.act==='noticePreview';
      const action=full?t(playing?"Pausar {bell}":"Escuchar {bell}",{bell:button.dataset.label}):
        t(playing?"Pausar la prueba de timbre":"Probar timbre");
      const icon=playing?'<span class="pause-icon" aria-hidden="true"></span>':'<span aria-hidden="true">▶</span>';
      button.innerHTML=full?`${icon} ${html(action)}`:icon;
      button.setAttribute('aria-label',action);
      button.dataset.hint=action;
      if(tooltipButton===button)showHint(button);
      return;
    }
    if (!button.dataset.previewIcon) return;
    const action=playing?t("Detener muestra"):t("Escuchar ")+button.dataset.previewLabel;
    button.textContent=playing?'■':'▶';
    button.setAttribute('aria-label',action);
    button.dataset.hint=action;
    if(tooltipButton===button)showHint(button);
  }

  function stopPreview() {
    if (!app.preview) return;
    const {audio,button,label}=app.preview;
    app.preview=null;
    audio.pause();
    if (button.isConnected) {
      button.textContent=label;
      previewButtonState(button,false);
    }
  }

  function isBellPreview(button) {
    return ['bellPreview','noticePreview'].includes(button?.dataset.act);
  }
  function timedBellNearby() {
    if(data().bootstrap?.remote)return false;
    const now=Date.now();
    return !!data().occurrences?.playback||todayNotices().some(({notice})=>
      notice.status==='scheduled'&&Date.parse(notice.playAt)>=now-2000&&Date.parse(notice.playAt)<=now+2500);
  }

  function playPreview(path, button) {
    if (!path) return toast(t("Elegí una canción específica para escucharla."));
    const testBell=isBellPreview(button);
    if(testBell&&timedBellNearby()){stopPreview();toast(t("Hay otro aviso sonando o por comenzar."));return}
    const repeat=app.preview?.button===button;
    if(repeat&&testBell){
      const {audio}=app.preview;
      if(!audio.paused){audio.pause();previewButtonState(button,false)}
      else{previewButtonState(button,true);audio.play().catch(error=>{if(error.name!=='AbortError'&&app.preview?.audio===audio){stopPreview();toast(t("No se pudo reproducir la muestra."))}})}
      return;
    }
    stopPreview();
    if(repeat)return;
    for (const audio of root.querySelectorAll('.pilot-preview audio')) audio.pause();
    const audio=new Audio(API+path);
    const label=button.textContent;
    audio.volume=previewVolume();
    app.preview={audio,button,label};
    if(button.dataset.previewIcon||testBell)previewButtonState(button,true);else button.textContent=t("Detener muestra");
    audio.addEventListener('ended',()=>{if(app.preview?.audio===audio)stopPreview()},{once:true});
    const failed=()=>{if(app.preview?.audio===audio){stopPreview();toast(t("No se pudo reproducir la muestra."))}};
    audio.addEventListener('error',failed,{once:true});
    audio.play().catch(error=>{if(error.name!=='AbortError')failed()});
  }
  function calendarPage(){
    const c=data().calendar, events=data().calendarEvents?.items||[];
    const closes=(data().schedule?.dateOverrides||[]).filter(item=>item.kind==='closed');
    const local=data().schedule?.closures||[];
    const action=DEMO?'':c?.configured?linkButton('calendarSync',app.calendarBusy?t("Sincronizando…"):t("Sincronizar ahora"),'primary'):data().bootstrap?.remote?'':linkButton('calendarConnect',t("Vincular Google Calendar"),'primary');
    return `${pageTitle(t("Calendario"),t("Feriados, vacaciones y cambios del calendario escolar."),action)}
      <section class="panel panel-pad"><div class="section-top"><h2 class="section-title">Google Calendar</h2>
      <span class="chip ${c?.configured?'neutral':'warning'}">${c?.configured?html(stateLabel(c.state)):t("Sin vincular")}</span></div>
      ${c?.configured?`${keyValue(t("Calendario"),c.calendarName)}${keyValue(t("Última sincronización"),c.lastSyncAt?fullTime(c.lastSyncAt):null)}
      ${keyValue(t("Próxima sincronización"),c.nextCheckAt?fullTime(c.nextCheckAt):null)}
      ${c.lastError?`<p class="error-note">${html(apiError(c.lastError,'No se pudo actualizar el calendario de Google.'))}</p>`:''}
      <p class="hint">${t("Se actualiza cada 15 minutos y conserva la última copia en esta Mac cuando falta internet.")}</p>`:
      `<p>${(data().bootstrap?.remote?t('Vinculá Google Calendar desde la Mac de la escuela.'):t("Vinculá la cuenta que tiene acceso al calendario de la escuela. RWS solo podrá leer eventos."))}</p><p class="hint">${t("Para ensayar hoy, podés agregar feriados o vacaciones acá mismo.")}</p>`}</section>
      <section class="panel panel-pad secondary-panel"><div class="section-top"><h2 class="section-title">${t("Días sin timbre")}</h2>
      ${DEMO?'':linkButton('calendarClosure',t("Marcar feriado o vacaciones"))}</div>
      ${closes.map(item=>`<div class="item"><strong>${html(item.reason||t("Cierre escolar"))}</strong><div class="item-sub">${html(item.date)} · Google Calendar</div></div>`).join('')}
      ${local.map(item=>`<div class="item"><strong>${html(item.reason)}</strong><div class="item-sub">${html(item.from)}${item.to!==item.from?t(" al ")+html(item.to):''} ${t("· Esta Mac")}</div></div>`).join('')}
      ${closes.length||local.length?'':`<p class="hint">${t("Todavía no hay cierres guardados.")}</p>`}</section>
      ${cap('calendar.classify')&&events.length?`<details class="panel panel-pad secondary-panel"><summary>${t("Eventos de Google Calendar")}</summary>
      <p class="hint">${t("Solo se aplican cierres reconocidos. Un evento ambiguo queda pendiente.")}</p>
      ${events.map(e=>`<div class="item"><strong>${html(e.title==='(sin título)'?t(e.title):e.title)}</strong><div class="item-sub">${html(e.date)} · ${html(({closed:t("Cierre"),special:t("Horario especial"),informative:t("Informativo")})[e.classification]||t("Pendiente"))}</div><div class="actions">${['closed','special','informative'].map(kind=>`<button class="btn compact" data-calendar-kind="${kind}" data-id="${html(e.id)}" data-version="${html(e.version)}">${kind==='closed'?t("Cerrar clases"):kind==='special'?t("Horario especial"):t("Informativo")}</button>`).join('')}</div></div>`).join('')}</details>`:''}`;
  }
  function requireCapability(capability,next,message){
    if(DEMO||!data().bootstrap)return false;
    if(cap(capability))return true;
    if(data().bootstrap.remote){toast(t('Tu acceso web es de solo lectura.'));return false}
    app.afterLogin=next;
    openLogin(message);
    return false;
  }
  async function syncCalendar(){
    if(app.calendarBusy||!requireCapability('calendar.sync',syncCalendar,t("Ingresá con tu clave para sincronizar el calendario.")))return;
    app.calendarBusy=true;render();
    try {
      const result=await getJSON('/calendar/sync',{method:'POST',body:'{}',timeout:45000});
      await load();
      toast(result.state==='synced'?t("Calendario sincronizado."):(result.lastError?apiError(result.lastError,'No se pudo actualizar el calendario de Google.'):'')||t("Se conserva la última copia del calendario."));
    }catch(error){toast(error.message)}
    finally{app.calendarBusy=false;if(app.page==='calendar')render()}
  }
  function openCalendarConnect(){
    if(!requireCapability('calendar.sync',openCalendarConnect,t("Ingresá con tu clave para vincular Google Calendar.")))return;
    modal(`<h2 id="modal-title">${t("Vincular Google Calendar")}</h2>
      <p class="hint">${t("En Google Calendar, buscá el ID en Configuración → Integrar el calendario. Para el calendario principal de tu cuenta podés usar")} <strong>primary</strong>.</p>
      <form id="calendar-connect-form"><label><span class="field-label">${t("ID del calendario")}</span><input class="field" required name="calendarId" maxlength="240"></label>
      <label><span class="field-label">${t("Archivo JSON de Google Cloud")}</span><input required class="field" type="file" name="client" accept=".json,application/json"></label>
      <p class="hint">${t("Debe ser un cliente OAuth de tipo Aplicación de escritorio con Google Calendar API habilitada.")}</p>
      <p class="hint form-message" data-message role="status"></p><div class="form-actions">${linkButton('closeModal',t("Cancelar"))}<button class="btn primary" type="submit">${t("Preparar autorización")}</button></div></form>`);
  }
  async function prepareCalendar(form){
    if(app.calendarBusy||!form.reportValidity())return;
    app.calendarBusy=true;
    const message=form.querySelector('[data-message]');
    try{
      const fields=new FormData(form), file=fields.get('client');
      if(file.size>32000)throw Error(t("El archivo JSON supera el tamaño esperado."));
      let client;
      try{client=JSON.parse(await file.text())}catch{throw Error(t("El archivo debe ser un JSON de Google Cloud."))}
      const result=await getJSON('/calendar/connect',{method:'POST',body:JSON.stringify({calendarId:String(fields.get('calendarId')).trim(),client})});
      const authorization=new URL(result.authorizationUrl);
      if(authorization.origin!=='https://accounts.google.com')throw Error(t("La dirección de autorización de Google no es válida."));
      modal(`<h2 id="modal-title">${t("Autorizá la lectura")}</h2><p>${t("Elegí la cuenta de la escuela en Google. Cuando termine, volvé a esta ventana y tocá Listo.")}</p>
        <div class="form-actions"><a class="btn primary" href="${html(authorization.href)}" target="_blank" rel="noopener noreferrer">${t("Abrir Google")}</a>
        ${linkButton('calendarConnected',t("Listo"))}</div>`);
    }catch(error){message.textContent=error.message}
    finally{app.calendarBusy=false}
  }
  function genreLabel(genre) {
    return ({classical:t("Clásica"),'costa-rican':t("Costarricense"),'latin-american':t("Latinoamericana"),
      international:t("Internacional"),pop:'Pop',rock:'Rock','rock-es':t("Rock en español"),
      scottish:t("Gaitas escocesas"),samba:t("Samba brasileña"),tango:'Tango',ragtime:'Ragtime',
      electronic:t("Electrónica"),jazz:'Jazz',funk:'Funk',world:t("Músicas del mundo"),other:t("Sin categoría"),
    })[genre]||genre||t("Sin categoría");
  }
  function searchable(value){return String(value).normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase()}
  function filterMusic() {
    const query=searchable(app.musicSearch);
    let count=0;
    for(const card of root.querySelectorAll('[data-song-card]')){
      card.hidden=!(card.dataset.search.includes(query)&&(!app.musicGenre||card.dataset.genre===app.musicGenre));
      if(!card.hidden)count++;
    }
    const empty=document.getElementById('no-music-results');
    if(empty)empty.hidden=count>0;
  }
  function sourceName(id){
    return ({commons:'Wikimedia Commons',goldberg:'Open Goldberg Variations',
      incompetech:'Incompetech · Kevin MacLeod',local:t("Archivo local"),renewal:t("Renovación semanal"),archive:t("Archivo musical")})[id]||'';
  }
  function librarySize(bytes){
    const unit=bytes>=1e9?'gigabyte':'megabyte';
    return new Intl.NumberFormat(language,{style:'unit',unit,unitDisplay:'short',maximumFractionDigits:1})
      .format(bytes/(unit==='gigabyte'?1e9:1e6));
  }
  function recentMusic(songs,preview,lastImport){
    const addedIds=new Set(lastImport?.results.filter(item=>['added','restored'].includes(item.status)).map(item=>item.songId));
    const added=songs.filter(song=>addedIds.has(song.id));
    const fresh=added.length?added:songs.filter(song=>Date.parse(song.addedAt)>Date.now()-14*86400000)
      .sort((a,b)=>Date.parse(b.addedAt)-Date.parse(a.addedAt)).slice(0,5);
    const rejected=lastImport?.results.filter(item=>item.status==='rejected').length||0;
    if(!fresh.length&&!rejected&&!lastImport?.message)return '';
    return `<section class="panel panel-pad recent-music"><div class="section-top">
      <h2 class="section-title">${t(added.length?"Últimas descargas":"Incorporaciones recientes")}</h2>
      ${added.length&&lastImport?.finishedAt?`<small class="hint">${html(day(lastImport.finishedAt))} · ${html(sourceName(lastImport.source))}</small>`:''}</div>
      ${fresh.length?`<ul class="recent-tracks">${fresh.map(song=>`<li><div><strong>${html(song.title)}</strong>
        <small>${html([song.artist,genreLabel(song.genre)].filter(Boolean).join(' · '))}</small></div>
        ${preview('library',song.previewTrackId,song.title)}</li>`).join('')}</ul>`:''}
      ${rejected?`<p class="hint">${html(t("Grabaciones que no pasaron la validación: {count}",{count:rejected}))}</p>`:''}
      ${lastImport?.message?`<p class="hint">${html(apiError(lastImport.message))}</p>`:''}</section>`;
  }
  function musicStorage(settings){
    if(!settings)return '';
    return `<div class="music-storage"><span>${html(t("{used} de {limit}",{used:librarySize(settings.bytes),limit:librarySize(settings.limitBytes)}))}</span>
      <span>${settings.enabled?html(t("Esta semana: {added} de {goal} nuevas",{added:settings.weekAdded,goal:settings.count})):t("Renovación semanal pausada")}</span>
      ${cap('library.write')?linkButton('musicRenewal',t("Renovación semanal"),'compact flat'):''}</div>`;
  }
  function changeMusicRenewal(){
    const settings=data().library?.renewal;
    if(!settings)return;
    modal(`<h2 id="modal-title">${t("Renovación semanal")}</h2>
      <form id="renewal-form">
        <label class="check-line"><input name="enabled" type="checkbox" ${settings.enabled?'checked':''}> ${t("Buscar música cada semana")}</label>
        <label><span class="field-label">${t("Meta de canciones nuevas")}</span>
          <select class="field" name="count">${[9,12,15].map(count=>`<option ${count===settings.count?'selected':''}>${count}</option>`).join('')}</select></label>
        <p class="hint">${t("Cuando la biblioteca crece, RWS archiva canciones con un original verificable. Podés traerlas de vuelta desde Música.")}</p>
        ${settings.canPrepare?'':`<p class="hint">${t("Instalá FFmpeg en esta Mac para preparar los recortes de los dos avisos.")}</p>`}
        <p class="hint">${t("Mantené los créditos musicales accesibles para la comunidad escolar.")}</p>
        <div class="form-actions">${linkButton('closeModal',t("Cancelar"))}<button type="submit" class="btn primary">${t("Guardar")}</button></div>
      </form>`);
  }
  async function saveMusicRenewal(form){
    if(app.editing||!cap('library.write'))return;
    app.editing=true;
    const fields=new FormData(form), enabled=fields.has('enabled');
    try{
      await getJSON('/library/renewal',{method:'POST',body:JSON.stringify({enabled,count:Number(fields.get('count'))})});
      closeModal();
      await load();
      toast(t(enabled?"Renovación semanal activa":"Renovación semanal pausada"));
    }catch(error){toast(error.message)}
    finally{app.editing=false}
  }
  function recoverSong(id,inArchive){
    if(!cap('library.write'))return '';
    return `<button type="button" class="btn compact" data-act="${inArchive?'restoreArchive':'restoreSong'}" data-id="${html(id)}">${t("Traer de vuelta")}</button>`;
  }
  function archivePanel(archived){
    if(!archived.length)return '';
    return `<details class="panel panel-pad secondary-panel music-archive"><summary>${t("Archivo musical")} (${archived.length})</summary>
      ${archived.map(song=>`<div class="item row-between archive-song"><div><strong>${html(song.title)}</strong>
        <small>${html([song.artist,genreLabel(song.genre)].filter(Boolean).join(' · '))}${song.lastPlayed?` · ${t("Último timbre")} ${day(song.lastPlayed.at)}`:''}</small></div>
        ${song.canRestore?recoverSong(song.id,true):`<small class="hint">${t("Original no verificable")}</small>`}</div>`).join('')}</details>`;
  }
  function library() {
    const songs=data().library?.songs||(DEMO?(data().library?.items||[]).map(item=>({...item,previewTrackId:null})):[]);
    const signatures=data().signatures?.items||[];
    const history=data().library?.history||[];
    const lastImport=data().library?.lastImport;
    const batchSongs=new Set(lastImport?.results.filter(item=>['added','restored'].includes(item.status)).map(item=>item.songId));
    const removed=data().library?.removed||[];
    const archived=data().library?.archived||[];
    const returnable=new Set(archived.filter(song=>song.canRestore).map(song=>song.id));
    const hidden=new Set(removed.map(song=>song.id));
    const genres=[...new Set(songs.map(song=>song.genre||'other'))].sort((a,b)=>genreLabel(a).localeCompare(genreLabel(b),language));
    const preview=(collection,id,label)=>id&&!DEMO?`<button class="btn player-button" type="button" data-preview-icon="true"
      aria-label="${t("Escuchar")} ${html(label)}" data-preview-label="${html(label)}" data-preview-path="/${collection}/${encodeURIComponent(id)}/preview">▶</button>`:'';
    const last=song=>song.lastPlayed?`<span>${t("Último timbre")}</span><strong>${day(song.lastPlayed.at)} · ${clock(song.lastPlayed.at)}</strong>
      ${song.lastPlayed.blockLabel?`<span>${html(song.lastPlayed.blockLabel)}</span>`:''}`:`<span>${t("Aún no sonó como timbre")}</span>`;
    return `${pageTitle(t("Música"),t("Escuchá las firmas y elegí qué canciones entran en la rotación."),DEMO?'':linkButton('addSong',t("＋ Agregar música"),'primary'))}
      ${app.musicJob?`<p class="hint" role="status" data-music-job>${html(app.musicJob)}</p>`:''}
      <section class="panel panel-pad signatures-panel"><h2 class="section-title">${t("Firmas sonoras")}</h2><div class="signature-strip">
      ${signatures.map(item=>`<div class="signature-tile"><strong>${html(cueTitle(item))}</strong>${preview('signatures',item.id,cueTitle(item))}</div>`).join('')||`<p class="empty">${t("Todavía no hay firmas.")}</p>`}</div></section>
      ${recentMusic(songs,preview,lastImport)}
      <section class="music-library"><div class="music-toolbar"><h2 class="section-title">${t("Canciones")}</h2><div class="music-filters">
      <label><span class="sr-only">${t("Buscar canciones")}</span><input id="music-search" class="field" type="search" value="${html(app.musicSearch)}" placeholder="${t("Buscar canción, artista o género")}"></label>
      <label><span class="sr-only">${t("Filtrar por categoría")}</span><select id="music-genre" class="field"><option value="">${t("Todas las categorías")}</option>
      ${genres.map(genre=>`<option value="${html(genre)}" ${genre===app.musicGenre?'selected':''}>${html(genreLabel(genre))}</option>`).join('')}</select></label></div></div>
      ${musicStorage(data().library?.renewal)}
      <div class="music-tiles">${songs.map(song=>{const genre=genreLabel(song.genre);return `<article class="panel music-tile" data-song-card data-genre="${html(song.genre||'other')}" data-search="${html(searchable([song.title,song.artist,genre].join(' ')))}">
      <div class="row-between"><span class="music-category">${html(genre)}</span>${preview('library',song.previewTrackId,song.title)}${DEMO?'':`<button class="remove-song" type="button" data-act="removeSong" data-id="${html(song.id)}" aria-label="${t("Quitar")} ${html(song.title)}">×</button>`}</div>
      <div><h3>${html(song.title)}</h3><p>${html(song.artist||'')}</p>
        ${batchSongs.has(song.id)?`<span class="new-track">${t("Recién agregada")}</span>`:''}</div><div class="music-last">${last(song)}</div></article>`}).join('')}</div>
      <p class="hint" id="no-music-results" hidden>${songs.length?t("No hay coincidencias con esta búsqueda."):t("Todavía no hay canciones disponibles.")}</p></section>
      ${removed.length?`<details class="panel panel-pad secondary-panel removed-songs"><summary>${t("Canciones quitadas (")}${removed.length})</summary>${removed.map(song=>`<div class="item row-between"><span>${html(song.title)}</span><button type="button" class="btn compact" data-act="restoreSong" data-id="${html(song.id)}">${t("Recuperar")}</button></div>`).join('')}</details>`:''}
      ${archivePanel(archived)}
      <details class="panel panel-pad secondary-panel music-history"><summary data-hint="${t("Ver fecha, hora y bloque de los avisos que sonaron.")}">${t("Historial de timbres")}</summary>
      ${history.length?`<ul>${history.map(item=>`<li><strong>${html(item.title||t("Grabación local"))}</strong><span>${day(item.at)} · ${html(t("Empezó a las {time}",{time:exactClock(item.at)}))}${item.blockLabel?' · '+html(bellBlock(displayBlockName(item.blockLabel),item.blockStartAt)):''}${item.kind?' · '+html(bellLabel(item.kind)):''}</span>${returnable.has(item.songId)?recoverSong(item.songId,true):hidden.has(item.songId)?recoverSong(item.songId,false):''}</li>`).join('')}</ul>`:`<p class="hint">${t("Todavía no se registraron timbres reproducidos.")}</p>`}</details>`;
  }
  function openRemove(id){
    if(!requireCapability('library.write',()=>openRemove(id),t("Ingresá con tu clave para editar la biblioteca.")))return;
    const song=data().library?.songs?.find(item=>item.id===id);
    if(!song)return;
    modal(`<h2 id="modal-title">${t("¿Quitar esta canción?")}</h2><p><strong>${html(song.title)}</strong> ${t("saldrá de la rotación. Podés recuperarla en Canciones quitadas.")}</p>
      <p class="hint form-message" role="status" data-message></p><div class="form-actions">
      ${linkButton('closeModal',t("Cancelar"))}<button class="btn danger" type="button" data-act="confirmRemove" data-id="${html(id)}">${t("Quitar canción")}</button></div>`);
  }
  async function updateSong(id,action){
    if(!requireCapability('library.write',()=>updateSong(id,action),t("Ingresá con tu clave para editar la biblioteca."))||app.editing)return;
    app.editing=true;
    try{
      await getJSON('/library/song',{method:'POST',body:JSON.stringify({id,action})});
      closeModal();
      await load();
      toast(action==='remove'?t("Canción quitada de la rotación."):t("Canción recuperada."));
    }catch(error){const message=dialogRoot.querySelector('[data-message]');if(message)message.textContent=error.message;else toast(error.message)}
    finally{app.editing=false}
  }
  function genreOptions(list,all=false){
    return (all?`<option value="">${t("Mezcla de géneros")}</option>`:'')+list.map(item=>`<option value="${html(item)}">${html(genreLabel(item))}</option>`).join('');
  }
  async function openAddSong(mode='source'){
    if(!requireCapability('library.write',()=>openAddSong(mode),t("Ingresá con tu clave para agregar música.")))return;
    if(app.musicBusy)return toast(app.musicJob||t("Ya se está agregando música."));
    try{
      const info=await getJSON('/library/sources');
      const tabs=`<div class="schedule-tabs" aria-label="${t("Origen de la música")}">
        <button type="button" class="btn ${mode==='source'?'primary':''}" data-act="openSongSource">${t("De un catálogo")}</button>
        <button type="button" class="btn ${mode==='file'?'primary':''}" data-act="openSongFile">${t("De un archivo")}</button></div>`;
      const sources=info.sources;
      modal(`<h2 id="modal-title">${t("Agregar música")}</h2>${tabs}
        ${!info.ffmpeg?`<p class="empty">${t("Instalá FFmpeg en esta Mac para preparar los recortes de los dos avisos.")}</p>`:mode==='file'?
        `<form id="music-file-form"><label><span class="field-label">${t("Archivo WAV, MP3, M4A, AIFF, FLAC u OGG")}</span><input required class="field" name="file" type="file" accept=".wav,.mp3,.m4a,.aif,.aiff,.flac,.ogg"></label>
        <div class="formgrid"><label><span class="field-label">${t("Título")}</span><input required class="field" name="title" maxlength="160"></label><label><span class="field-label">${t("Artista (opcional)")}</span><input class="field" name="artist" maxlength="160"></label></div>
        <label><span class="field-label">${t("Género")}</span><select class="field" name="genre">${genreOptions(info.genres)}</select></label>
        <label><span class="field-label">${t("Licencia o permiso")}</span><input required class="field" name="rights" maxlength="260"></label>
        <label class="check-line"><input type="checkbox" name="confirmed" required> ${t("Verifiqué el contenido y tengo permiso para guardar, recortar y usar esta grabación como timbre.")}</label>
        <p class="hint">${t("La Mac prepara ambos fragmentos. Elegí una grabación de 53 segundos a 10 minutos, de hasta 32 MB.")}</p>
        ${songSubmit(t("Agregar archivo"))}</form>`:
        `<form id="music-source-form"><label><span class="field-label">${t("Catálogo")}</span><select class="field" name="source" id="music-source">
        ${sources.map(source=>`<option value="${html(source.id)}" data-genres="${html(source.genres.join(','))}"
          data-counts="${html(JSON.stringify(source.counts||{}))}" data-pending="${source.pending??''}"
          ${source===sources.find(item=>item.available)?'selected':''}>${html(sourceName(source.id))}</option>`).join('')}</select></label>
        <div class="formgrid"><label><span class="field-label">${t("Género")}</span><select class="field" name="genre"></select></label>
        <label><span class="field-label">${t("Cantidad")}</span><select class="field" name="count"></select></label></div>
        <p class="hint" data-source-description></p>
        ${songSubmit(t("Descargar canciones"))}</form>`}`);
      const sourceForm=dialogRoot.querySelector('#music-source-form');
      if(sourceForm)updateSourceOptions(sourceForm,true);
    }catch(error){toast(error.message)}
  }
  function updateSourceOptions(form,changedSource=false){
    const option=form.elements.source.selectedOptions[0];
    const genre=form.elements.genre,count=form.elements.count;
    if(changedSource)genre.innerHTML=genreOptions(option.dataset.genres.split(',').filter(Boolean),true);
    const pending=option.dataset.pending===''?null:Number(option.dataset.pending);
    const available=genre.value&&pending!==null?JSON.parse(option.dataset.counts)[genre.value]||0:pending;
    const max=Math.min(15,available??15),selected=Math.min(max,Number(count.value)||4);
    count.innerHTML=Array.from({length:max},(_,i)=>`<option ${i+1===selected?'selected':''}>${i+1}</option>`).join('');
    count.disabled=max===0;
    genre.disabled=pending===0;
    form.querySelector('button[type="submit"]').disabled=max===0;
    form.querySelector('[data-source-description]').textContent=available===null?
      t("Catálogo de Kevin MacLeod. RWS busca grabaciones instrumentales verificadas en el género elegido."):
      available===0?t("Ya tenés toda la selección revisada para RWS."):t("Grabaciones revisadas disponibles para esta selección: {count}",{count:available});
  }
  function songSubmit(label){
    return `<p class="hint form-message" role="status" data-message></p><div class="form-actions">${linkButton('closeModal',t("Cancelar"))}<button class="btn primary" type="submit">${html(label)}</button></div>`;
  }
  async function addSongFile(form){
    if(app.musicBusy||!form.reportValidity())return;
    const data=new FormData(form);
    const file=data.get('file'), message=form.querySelector('[data-message]');
    if(file.size>32*1024*1024){message.textContent=t("El archivo supera 32 MB.");return}
    const metadata={...Object.fromEntries(data),confirmed:data.has('confirmed'),extension:file.name.split('.').pop().toLowerCase()};
    delete metadata.file;
    app.musicBusy=true;message.textContent=t("Guardando archivo y preparando los avisos…");
    try{
      await getJSON('/library/import/file',{method:'POST',body:file,headers:{'Content-Type':'application/octet-stream','X-RWS-Audio':encodeURIComponent(JSON.stringify(metadata))},timeout:175000});
      closeModal();await load();toast(t("Canción agregada a la rotación."));
    }catch(error){message.textContent=error.message;if(!message.isConnected)toast(error.message)}
    finally{app.musicBusy=false}
  }
  function addSongSource(form){
    if(!form.reportValidity())return;
    const data=new FormData(form);
    musicImport('/library/import/source',{source:data.get('source'),genre:data.get('genre'),count:Number(data.get('count'))},form);
  }
  async function musicImport(route,body,form){
    if(app.musicBusy||!requireCapability('library.write',()=>musicImport(route,body,form),t("Ingresá con tu clave para agregar música.")))return;
    const message=form?.querySelector('[data-message]');
    app.musicBusy=true;
    if(message)message.textContent=t("Preparando la descarga…");
    try{
      const request=await getJSON(route,{method:'POST',body:JSON.stringify(body)});
      closeModal();
      app.musicJob=t("Buscando y preparando grabaciones…");
      render();
      for(let attempt=0;attempt<300;attempt++){
        await new Promise(resolve=>setTimeout(resolve,1700));
        const job=await getJSON('/library/jobs/'+encodeURIComponent(request.id));
        const added=job.results.filter(item=>item.status==='added').length;
        if(job.status==='running'){
          app.musicJob=route.includes('/restore')?t("Recuperando la grabación…"):
            `${t("Descargando y preparando música ·")} ${added} ${t("de")} ${job.count} ${t("agregadas")}`;
          const status=document.querySelector('[data-music-job]');
          if(status)status.textContent=app.musicJob;
          continue;
        }
        if(job.status==='error')app.musicJob=apiError(job.message);
        else if(job.results.some(item=>item.status==='restored'))app.musicJob=t("Canción recuperada.");
        else app.musicJob=added?`${added} ${added===1?t("canción agregada"):t("canciones agregadas")}.`:
          t("El catálogo no aportó grabaciones nuevas para esa selección.");
        await load();toast(app.musicJob);return;
      }
      app.musicJob=t("La descarga sigue en la Mac. Volvé a Música para ver las canciones que se incorporaron.");
      toast(app.musicJob);
    }catch(error){
      app.musicJob=null;
      if(message?.isConnected)message.textContent=error.message;
      else{render();toast(error.message)}
    }finally{app.musicBusy=false}
  }
  function previewPanel() {
    const available = data().bootstrap?.pilot?.previews || [];
    if (!available.length) return '';
    return `<section class="panel panel-pad pilot-preview">
      <h2 class="section-title">${t("Escuchá los avisos de prueba")}</h2>
      <p class="section-sub">${t("Tocá ▶ en esta ventana. La muestra suena en la salida de audio de tu Mac.")}</p>
      <div class="pilot-audio-grid">${available.map(letter => `<div><strong>${t("Aviso")} ${letter}</strong>
        <audio controls preload="none" aria-label="${t("Escuchar aviso")} ${letter} completo" src="${API}/pilot/preview/${letter}"></audio>
        <p class="hint" role="status" data-preview-error></p></div>`).join('')}</div>
    </section>`;
  }

  async function loadSimulation() {
    if (DEMO || !data().bootstrap) return;
    const date = app.simDate;
    const sample = !!data().bootstrap.pilot && app.simSample;
    const request = ++app.simRequest;
    app.simulation = { loading:true, date, sample };
    render();
    try {
      const endpoint = sample ? `/pilot/simulation?date=${encodeURIComponent(date)}` :
        `/occurrences?from=${encodeURIComponent(date)}&to=${encodeURIComponent(addDays(date, 1))}`;
      const result = await getJSON(endpoint);
      if (app.simRequest === request) app.simulation = { items:result.items || [], date, sample };
    } catch (e) {
      if (app.simRequest === request) app.simulation = { error:e.message, date, sample };
    } finally {
      if (app.simRequest === request && app.page === 'simulator') render();
    }
  }

  function simulator() {
    const sample = !!data().bootstrap?.pilot && app.simSample;
    const simulation = app.simulation;
    const source = DEMO ? occurrences() : simulation?.items || [];
    const list = source.filter(o => {
      const date = asDate(o.targetStartAt);
      return date && crDate(date) === app.simDate;
    }).flatMap(o => (o.notices || []).map(n => ({o, n})))
      .filter(({n}) => clock(n.playAt || n.targetEndAt) >= app.simTime)
      .sort((a,b) => new Date(a.n.playAt || a.n.targetEndAt) - new Date(b.n.playAt || b.n.targetEndAt));
    const button = data().bootstrap?.pilot ? linkButton('simSwitch',sample?t("Ver horario real"):t("Cargar jornada de prueba"),'compact') :
      publicSite?'':linkButton('demoSwitch',DEMO?t("Salir de demo"):t("Abrir demo"),'compact');
    const rows = list.map(({o,n}) => `<div class="item"><div class="row-between"><strong>${clock(n.playAt)}</strong>${sample?'':chip(n.status)}</div>
      <div class="item-sub">${t("Aviso")} ${n.kind==='first'?'A':'B'} · ${html(displayBlockName(o.label,o.type))} ${t("a las")} ${clock(o.targetStartAt)} ${t("· termina")} ${clock(n.targetEndAt)}</div></div>`).join('');
    const hint = simulation?.loading ? t("Calculando la jornada…") : simulation?.error ||
      (source.length ? t("No quedan avisos después de esta hora. Probá con las 07:45.") : t("No hay clases para esa fecha en el horario real."));
    return `${pageTitle(t("Simulador"),sample?t("Jornada de prueba · 12 clases. La simulación no programa alarmas."):t("Explorá los avisos de una fecha sin tocar la programación."),button)}
      ${sample?previewPanel():''}
      <div class="two-col"><section class="panel panel-pad"><h2 class="section-title">${t("Explorar una jornada")}</h2>
      <div class="inputrow" style="margin-top:17px"><label><span class="field-label">${t("Fecha en Costa Rica")}</span><input class="field" type="date" id="sim-date" value="${html(app.simDate)}" required></label>
      <label><span class="field-label">${t("Mostrar avisos desde")}</span><input class="field" type="time" id="sim-time" value="${html(app.simTime)}" required></label></div>
      <div class="explain" style="margin-top:17px">${t("A termina cinco minutos antes de la clase. B termina a la hora de inicio.")}</div></section>
      <section class="panel panel-pad"><h2 class="section-title">${list.length} ${t("avisos desde")} ${html(app.simTime)}</h2>
      <div class="item-list" style="margin-top:15px">${rows||`<div class="empty" role="status">${html(hint)}</div>`}</div></section></div>`;
  }
  function system(){const b=data().bootstrap;return `${pageTitle(t("Diagnóstico"),t("Estado del servicio y registro de avisos."))}
    <div class="two-col"><section class="panel panel-pad"><h2 class="section-title">${t("iMac y reproductor")}</h2>${keyValue(t("Servidor"),b?t("Conectado"):t("Sin conexión"))}${keyValue('API',b?.apiVersion)}${keyValue(t("Hora del servidor"),b?.serverTime?fullTime(b.serverTime):null)}${keyValue(t("Zona horaria"),b?.timezone||TZ)}${keyValue(t("Reproductor"),b?.system?.player?stateLabel(b.system.player):null)}${keyValue(t("Salida de audio"),b?.system?.audioOutput?.name)}${keyValue(t("Firmas disponibles"),b?.system?.library?.readySignatures)}${keyValue(t("Última actualización visual"),app.lastLoad?fullTime(app.lastLoad.toISOString()):null)}${cap('audio.test')&&!DEMO?`<div style="margin-top:20px"><p class="hint">${t("Pruebas locales de sonido")}</p>${linkButton('test:horn',t("Probar firma"),'compact')}${linkButton('test:musicA',t("Probar música A"),'compact')}${linkButton('test:musicB',t("Probar música B"),'compact')}<p class="hint" id="audio-result" role="status">${html(app.audioResult)}</p></div>`:''}${cap('audio.stop')&&!DEMO?`<div style="margin-top:20px"><button class="btn danger" data-act="stop">${t("■ Detener audio en la iMac")}</button></div>`:''}</section><section class="stack"><div class="panel panel-pad"><h2 class="section-title">${t("Usuario y capacidades")}</h2>${keyValue(t("Usuario"),t(b?.user?.displayName))}${keyValue(t("Rol"),b?.user?.role)}<div class="hint" style="margin-top:10px">${(b?.capabilities||[]).length?b.capabilities.map(x=>`<span class="chip neutral" style="margin:2px">${html(x)}</span>`).join(''):t("Sin capacidades autorizadas recibidas.")}</div></div><div class="panel panel-pad"><h2 class="section-title">${t("Firmas sonoras")}</h2><p class="hint">${t("La firma propia de RWS se carga como archivo local.")}</p><div class="item-list">${(data().signatures?.items||[]).map(x=>`<div class="item">${html(cueTitle(x)||x.name||x.id)}</div>`).join('')||`<div class="hint">${t("Aún no hay firma sonora cargada.")}</div>`}</div></div><div class="panel panel-pad"><h2 class="section-title">${t("Registro reciente")}</h2><div class="item-list">${(data().logs?.items||[]).slice(0,8).map(x=>`<div class="item"><strong>${html(x.action||x.type||t("Evento"))}</strong><div class="item-sub">${html(x.message||x.reason||t("Sin detalle"))} · ${x.createdAt?fullTime(x.createdAt):''}</div></div>`).join('')||`<p class="hint">${t("Sin entradas o ruta /logs pendiente.")}</p>`}</div></section></div>`}
  const updateErrors={
    UPDATE_AUDIO_SOON:'Hay un aviso cerca. Intentá actualizar después del timbre.',
    UPDATE_CONFIG_INVALID:'La configuración del canal de actualización no es válida.',
    UPDATE_BAD_SIGNATURE:'La firma de la actualización no coincide.',
    UPDATE_CHECK_FAILED:'No se pudo consultar el canal de actualizaciones.',
    UPDATE_DOWNLOAD_FAILED:'No se pudo descargar la actualización.',
    UPDATE_INSTALL_FAILED:'No se pudo instalar la actualización.',
    UPDATE_BOOT_FAILED:'La versión nueva no arrancó. Se restauró la versión anterior.',
    UPDATE_ROLLBACK_FAILED:'El servicio no pudo volver a arrancar. Revisá el registro local.',
    UPDATE_BUSY:'Ya hay una actualización en curso.',
    UPDATE_CHANGED:'La versión disponible cambió. Volvé a consultar.',
    UPDATE_INSTALLATION_UNSUPPORTED:'La actualización automática requiere la instalación de macOS del piloto.',
  };
  function updateSection(){
    const update=data().update;
    const remote=data().bootstrap?.remote;
    const downloads=remote?.downloadsUrl;
    if(downloads){
      return `<section class="panel panel-pad secondary-panel"><h2 class="section-title">${t('Descargas y actualizaciones')}</h2>
      <a class="btn primary" href="${html(downloads+'?lang='+language)}">${t('Descargar para Mac')}</a></section>`;
    }
    if(!update)return '';
    const progress=update.job?.status;
    const active=['downloading','installing'].includes(progress);
    const issue=update.error||update.job?.error;
    return `<section class="panel panel-pad secondary-panel" id="updates-section"><h2 class="section-title">${t('Actualizaciones')}</h2>
      ${keyValue(t('Versión instalada'),update.installed)}
      ${update.available?keyValue(t('Versión disponible'),update.available):''}
      ${!update.configured&&!issue?`<p class="hint">${t('El canal de actualizaciones todavía no está vinculado.')}</p>`:''}
      ${issue?`<p class="error-note" role="status">${html(t(updateErrors[issue]||updateErrors.UPDATE_INSTALL_FAILED))}</p>`:''}
      ${active?`<p role="status">${t(progress==='downloading'?'Descargando la actualización…':'Instalando la actualización…')}</p>`:''}
      ${progress==='installed'?`<p role="status">${t('Actualización instalada. Volvé a abrir RWS para cargar la app nueva.')}</p>`:''}
      ${update.configured&&!active?`<div class="actions">${linkButton('checkUpdate',t('Buscar actualizaciones'))}
        ${update.available?linkButton('installUpdate',t('Instalar actualización'),'primary'):''}</div>`:''}</section>`;
  }
  async function checkUpdate(install=false){
    if(app.updateBusy||!requireCapability('updates.manage',()=>checkUpdate(install),t('Ingresá con tu clave para actualizar RWS.')))return;
    const version=data().update?.available;
    if(install&&(!version||!confirm(t('RWS reiniciará el servicio local para instalar la actualización. ¿Continuar?'))))return;
    app.updateBusy=true;
    try {
      const status=await getJSON(install?'/updates/install':'/updates/check',{
        method:'POST',body:JSON.stringify(install?{version}:{}),timeout:16000,
      });
      app.data.update=status;
      if(app.page==='updates'||status.available)render();
      if(!install)toast(status.available?t('Hay una versión nueva de RWS.'):status.error?t(updateErrors[status.error]):t('RWS está al día.'));
    }catch(e){toast(t(updateErrors[e.code]||updateErrors.UPDATE_INSTALL_FAILED))}
    finally{app.updateBusy=false;}
  }
  function previewVolume(){
    const boot=data().bootstrap;
    const volume=boot?.system?.volume;
    return !boot?.remote&&Number.isFinite(volume)?Math.min(1,Math.max(0,volume)):0.25;
  }
  function volumeControls() {
    const boot=data().bootstrap;
    const volume=boot?.system?.volume;
    if(boot?.remote||!Number.isFinite(volume))return '';
    const percent=Math.round(volume*100);
    const enabled=cap('audio.volume');
    return `<div class="inline-volume">
      <label for="audio-volume">${t("Volumen")}</label>
      <input type="range" id="audio-volume" min="0" max="100" value="${percent}" ${enabled&&!app.volumeBusy?'':'disabled'}>
      <output for="audio-volume" id="audio-volume-value">${percent} %</output>
      <button type="button" class="btn compact volume-preview" data-act="bellPreview" aria-label="${t("Probar timbre")}"
        data-hint="${t(enabled?"Probar timbre en esta Mac":"Ingresá para ajustar el volumen y probar el timbre.")}"
        ${enabled?'':'disabled'}><span aria-hidden="true">▶</span></button></div>`;
  }
  async function saveVolume(input){
    if(app.volumeBusy||!cap('audio.volume'))return;
    app.volumeBusy=true;
    const saved=previewVolume();
    const volume=Number(input.value)/100;
    try{
      const result=await getJSON('/audio/volume',{method:'POST',body:JSON.stringify({volume})});
      if(data().bootstrap?.system)data().bootstrap.system.volume=result.volume;
      for(const audio of root.querySelectorAll('.pilot-preview audio'))audio.volume=result.volume;
      if(app.preview)app.preview.audio.volume=result.volume;
    }catch(error){
      const slider=document.getElementById('audio-volume');
      if(slider)slider.value=String(Math.round(saved*100));
      const output=document.getElementById('audio-volume-value');
      if(output)output.textContent=Math.round(saved*100)+' %';
      if(app.preview)app.preview.audio.volume=saved;
      toast(error.message);
    }finally{
      app.volumeBusy=false;
      const slider=document.getElementById('audio-volume');
      if(slider&&cap('audio.volume')){
        slider.disabled=false;
        if(Number(slider.value)/100!==volume&&Number(slider.value)/100!==previewVolume())saveVolume(slider);
      }
    }
  }
  function updatesPage() {
    return `${pageTitle(t("Actualizaciones"),t("Versiones de RWS para esta Mac"))}
      ${updateSection()}
      ${cap('schedule.write')?`<details class="panel panel-pad secondary-panel"><summary>${t("Herramientas técnicas")}</summary><div class="actions">
      <button class="btn compact" data-page="simulator">${t("Simulador")}</button><button class="btn compact" data-page="calendar">${t("Calendario")}</button>
      <button class="btn compact" data-page="system">${t("Diagnóstico")}</button></div></details>`:''}`;
  }

  function render() {
    if(!root)return;
    hideHint();
    stopPreview();
    const pageRenderer={home:upcoming,schedule:weekly,calendar:calendarPage,library,simulator,system,updates:updatesPage};
    root.innerHTML=`<div class="app">${sidebar()}<main class="main">${headingTop()}${pageRenderer[app.page]()}
      ${publicSite?'':`<footer class="foot-note app-footer"><div class="mobile-version">${versionControls()}</div>
      ${DEMO?'':`<a href="/creditos?lang=${language}">${t("Créditos musicales")}</a>`}${data().bootstrap?.remote?`<a href="${html(data().bootstrap.remote.downloadsUrl+'?lang='+language)}">${t('Descargar para Mac')}</a>`:''}</footer>`}</main>${navigation('mobile-nav')}</div>`;
    applyButtonHints(root);
    if(app.page==='library')filterMusic();
    for(const audio of root.querySelectorAll('.pilot-preview audio'))audio.volume=previewVolume();
  }
  function modal(htmlInner){dialogRoot.innerHTML=`<div class="modal-back" role="presentation"><div class="modal-window" role="dialog" aria-modal="true" aria-labelledby="modal-title">${htmlInner}</div></div>`;applyButtonHints(dialogRoot);hideHint()}
  function closeModal(){hideHint();stopPreview();app.afterLogin=null;dialogRoot.innerHTML=''}
  function openAction(action,id){const o=occurrences().find(x=>x.id===id);if(!o){toast(t("La ocurrencia ya no está disponible."));return}if(!DEMO&&!cap('occurrences.act')){toast(t("No tenés permiso para modificar horarios."));return}const when=getHourDate(o.targetStartAt);const move=action==='move';const text=action==='skip'?t("Cancelar este inicio de clase"):action==='restore'?t("Restaurar esta clase"):t("Posponer o cambiar hora");modal(`<h2 id="modal-title">${text}</h2><p class="hint">${html(displayBlockName(o.label,o.type))} · ${fullTime(o.targetStartAt)} ${t("· Versión")} ${html(o.version)}</p><form id="action-form"><input type="hidden" name="id" value="${html(o.id)}"><input type="hidden" name="action" value="${html(action)}"><input type="hidden" name="version" value="${html(o.version)}">${move?`<div class="formgrid"><label><span class="field-label">${t("Fecha · Costa Rica")}</span><input class="field" required type="date" name="date" value="${html(when.date)}"></label><label><span class="field-label">${t("Nueva hora · Costa Rica")}</span><input class="field" required type="time" name="time" value="${html(when.time)}"></label></div>`:''}<label><span class="field-label">${t("Motivo (opcional)")}</span><input class="field" maxlength="240" name="reason" placeholder="${t("Ej. Actividad especial")}"></label><div class="form-actions"><button class="btn" type="button" data-act="closeModal">${t("Volver")}</button><button type="button" data-act="confirmAction" class="btn ${action==='skip'?'danger':'primary'}">${t("Confirmar en")} ${DEMO?'demo':'iMac'}</button></div></form>`)}
  function actOnOccurrence(form){
    const fields=new FormData(form);
    let targetStartAt;
    try{targetStartAt=timeFromCR(String(fields.get('date')),String(fields.get('time')))}
    catch(error){toast(error.message);return}
    changeOccurrence('move',String(fields.get('id')),{expectedVersion:Number(fields.get('version')),
      reason:String(fields.get('reason')||'').trim()||undefined,targetStartAt,fromForm:true});
  }
  async function changeOccurrence(action,id,{noticeKind,featured,button,expectedVersion,reason,targetStartAt,fromForm}={}){
    if(app.busy||!cap('occurrences.act'))return;
    const existing=occurrences().find(item=>item.id===id);
    if(!existing){toast(t("La ocurrencia ya no está disponible."));return}
    if(!DEMO&&!globalThis.crypto?.randomUUID){toast(t("Este navegador requiere un contexto seguro para modificar horarios."));return}
    const payload={action,expectedVersion:expectedVersion??existing.version,requestId:globalThis.crypto?.randomUUID?.(),
      noticeKind,reason,targetStartAt,...(action==='restore'&&!noticeKind?{keepTime:true}:{})};
    app.busy=true;
    if(button)button.disabled=true;
    try{
      if(DEMO){
        existing.version++;
        if(action==='move'){existing.targetStartAt=targetStartAt;existing.notices=noticesFor(targetStartAt,existing.notices[0]?.trackId,existing.notices[1]?.trackId)}
        else if(!noticeKind){
          existing.status=action==='skip'?'skipped':'scheduled';
        }else{
          existing.noticeSkips||={};
          existing.noticeSkips[noticeKind]=action==='skip';
        }
        for(const notice of existing.notices)notice.status=existing.status==='skipped'||existing.noticeSkips?.[notice.kind]?'skipped':'scheduled';
      }else{
        const response=await getJSON(`/occurrences/${encodeURIComponent(id)}/actions`,{method:'POST',body:JSON.stringify(payload)});
        if(!response.occurrence)throw Error(t("La respuesta no confirmó la ocurrencia actualizada."));
        const items=app.data.occurrences.items;
        const index=items.findIndex(item=>item.id===id);
        if(index>=0)items[index]=response.occurrence;
        if(action==='replay')app.data.occurrences.playback=response.occurrence.notices.find(notice=>notice.kind===noticeKind);
      }
      if(featured&&action==='skip')app.pinnedBlock=id;
      if(action==='restore'&&app.pinnedBlock===id)app.pinnedBlock=null;
      if(fromForm)closeModal();
      render();
      if(button){
        const section=document.getElementById(featured?'today-status':'today-blocks');
        [...(section?.querySelectorAll('[data-occur-action]')||[])].find(control=>control.dataset.id===id&&control.dataset.noticeKind===noticeKind)?.focus({preventScroll:true});
      }
      toast(t(DEMO?"Demostración actualizada. No hubo cambios en iMac.":action==='replay'?"Repitiendo el aviso en la Mac.":"Cambio confirmado por la iMac."));
    }catch(error){
      if(error.code==='VERSION_CONFLICT'){
        if(fromForm)closeModal();
        app.busy=false;
        toast(t("Este horario fue modificado. Actualizando información…"));
        await load();
      }else toast(error.message);
    }finally{
      app.busy=false;
      if(button)button.disabled=false;
    }
  }
  function openStop(noticeId) {
    if(DEMO||!cap('audio.stop'))return;
    modal(`<h2 id="modal-title">${t("¿Detener el sonido?")}</h2><p>${t("Se detendrá el audio en curso. Los próximos avisos siguen programados.")}</p>
      <p class="hint" role="status" data-stop-message></p><div class="form-actions">${linkButton('closeModal',t("Volver"))}
      <button type="button" class="btn danger" data-act="confirmStop" data-id="${html(noticeId||'')}">${t("Detener audio")}</button></div>`);
    dialogRoot.querySelector('[data-act="closeModal"]').focus();
  }
  async function stopAudio(button){
    if(button.disabled)return;
    button.disabled=true;
    try{
      const result=await getJSON('/audio/stop',{method:'POST',body:JSON.stringify({noticeId:button.dataset.id||undefined})});
      closeModal();
      toast(t(result.result==='idle'?"Ya no hay audio sonando.":result.result==='changed'?"Ese aviso ya terminó.":"Se envió la orden de detener el audio."));
      await load();
    }catch(error){
      const message=dialogRoot.querySelector('[data-stop-message]');
      if(message)message.textContent=t("No se confirmó la orden: ")+error.message;
      button.disabled=false;
    }
  }
  function openLogin(message='') {
    modal(`<h2 id="modal-title">${t("Ingresar con clave")}</h2>${message?`<p class="hint">${html(message)}</p>`:''}
      <form id="login-form"><label><span class="field-label">${t("Clave")}</span><input class="field" type="password" name="password" required maxlength="128" autocomplete="current-password"></label>
      <div class="form-actions"><button class="btn" type="button" data-act="closeModal">${t("Cancelar")}</button><button class="btn primary" type="submit">${t("Ingresar")}</button></div></form>`);
    document.querySelector('#login-form input')?.focus();
  }
  async function login(form) {
    const password=String(new FormData(form).get('password')||'');
    try {
      await getJSON('/auth/login',{method:'POST',body:JSON.stringify({password})});
      const next=app.afterLogin;
      closeModal();
      await load();
      if(next)next();
      else toast(t("Sesión iniciada."));
    } catch(e){toast(t("No se pudo iniciar sesión: ")+e.message)}
  }
  function openPasswordChange(){
    stopPreview();
    modal(`<h2 id="modal-title">${t("Cambiar clave local")}</h2>
      <p class="hint">${t("Elegí una frase de al menos 12 caracteres que puedas recordar.")}</p>
      <form id="password-form">
      <label><span class="field-label">${t("Clave actual")}</span><input class="field" name="currentPassword" required autocomplete="current-password" type="password"></label>
      <label><span class="field-label">${t("Nueva clave")}</span><input class="field" name="newPassword" required minlength="12" maxlength="128" autocomplete="new-password" type="password"></label>
      <label><span class="field-label">${t("Confirmá la nueva clave")}</span><input class="field" name="confirm" required autocomplete="new-password" type="password"></label>
      <p class="hint form-message" role="status"></p>
      <div class="form-actions">${linkButton('closeModal',t("Cancelar"))}<button class="btn primary" type="submit">${t("Guardar clave")}</button></div></form>`);
  }
  async function changePassword(form){
    const fields=new FormData(form),message=form.querySelector('[role="status"]'),button=form.querySelector('[type="submit"]');
    if(fields.get('newPassword')!==fields.get('confirm')){message.textContent=t("Las claves nuevas no coinciden.");return}
    button.disabled=true;
    try{
      await getJSON('/auth/password',{method:'POST',body:JSON.stringify({
        currentPassword:fields.get('currentPassword'),newPassword:fields.get('newPassword'),
      })});
      closeModal();
      await load();
      openLogin(t("Clave actualizada. Ingresá con la nueva clave."));
    }catch(error){message.textContent=error.message;button.disabled=false}
  }
  async function logout(){try{await getJSON('/auth/logout',{method:'POST',body:'{}'});await load();toast(t("Sesión cerrada."))}catch(e){toast(e.message)}}
  function audioResult(message) {
    app.audioResult = message;
    const element = document.getElementById('audio-result');
    if (element) element.textContent = message;
  }

  async function testAudio(kind) {
    if (!cap('audio.test') || app.audioTesting) return;
    app.audioTesting = true;
    audioResult(t("Enviando prueba al reproductor de esta Mac…"));
    try {
      const response = await getJSON('/audio/test',{method:'POST',body:JSON.stringify({kind})});
      if (!response.testId) { audioResult(t("Prueba enviada. Revisá la salida de sonido de la Mac.")); return; }
      audioResult(t("Reproduciendo la prueba…"));
      for (let attempt = 0; attempt < 65; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 800));
        const result = await getJSON(`/audio/test/status?id=${encodeURIComponent(response.testId)}`);
        if (result.status === 'playing') continue;
        if (result.status === 'played') audioResult(t("Prueba terminada. Si no la escuchaste, revisá el volumen y la salida en Configuración del Sistema → Sonido."));
        if (result.status === 'stopped') audioResult(t("Prueba detenida."));
        if (result.status === 'error') audioResult(t("La Mac no pudo reproducir el audio. Revisá la salida de sonido o usá las muestras en Hoy."));
        return;
      }
      audioResult(t("El reproductor todavía no confirmó el resultado."));
    } catch (e) {
      audioResult(t("No se pudo completar la prueba: ")+e.message);
    } finally {
      app.audioTesting = false;
    }
  }

  function showPage(page) {
    stopPreview();
    hideHint();
    if (!pages.some(([name])=>name===page) && page!=='updates' && !cap('schedule.write')) page='home';
    app.page = page;
    let loading;
    if (page === 'simulator' && !DEMO && data().bootstrap) loadSimulation();
    else if(page==='schedule'&&app.scheduleView==='date'&&!DEMO)loading=loadDate();
    else render();
    window.scrollTo(0,0);
    return loading;
  }
  async function classifyEvent(button){if(!cap('calendar.classify'))return;const kind=button.dataset.calendarKind,id=button.dataset.id;if(!window.confirm(`${t("¿Clasificar este evento como")} ${t(({closed:"Cierre",special:"Horario especial",informative:"Informativo"})[kind]||kind)}?`))return;try{await getJSON(`/calendar/events/${encodeURIComponent(id)}/classification`,{method:'POST',body:JSON.stringify({classification:kind,expectedVersion:Number(button.dataset.version)})});toast(t("Clasificación confirmada."));await load()}catch(e){toast(t("No se aplicó la clasificación: ")+e.message);if(e.status===409)await load()}}
  root.addEventListener('click',e=>{
    const languageButton=e.target.closest('[data-language]');
    if(languageButton){chooseLanguage(languageButton.dataset.language);return}
    const page=e.target.closest('[data-page]');
    if(page){showPage(page.dataset.page);return}
    const edit=e.target.closest('[data-edit-block]');
    if(edit){openBlock(edit.dataset.editBlock);return}
    const preview=e.target.closest('[data-preview-path]');
    if(preview){playPreview(preview.dataset.previewPath,preview);return}
    const classification=e.target.closest('[data-calendar-kind]');
    if(classification){classifyEvent(classification);return}
    const a=e.target.closest('[data-act]');
    if(a){
      const action=a.dataset.act;
      if(action==='refresh')load();
      if(action==='addToday'){a.closest('details').open=false;openTodayBlock()}
      if(action==='addSchedule')showWeeklyForm();
      if(action==='editTodayBlock')openTodayBlock(a.dataset.id);
      if(action==='addBlock'){
        if(app.scheduleView==='week')showWeeklyForm();
        else if(app.dateSchedule?.date===app.date&&!app.dateSchedule.closed)openBlock(null,app.date);
      }
      if(action==='cancelWeekly'){
        app.weeklyFormOpen=false;app.quickDraft=null;render();
        root.querySelector('[data-act="addBlock"]')?.focus();
      }
      if(action==='goDate'||action==='dateView')showDate(a.dataset.date||(action==='goDate'?crDate(new Date()):app.date));
      if(action==='weekView'){app.scheduleView='week';render()}
      if(action==='editDate')openBlock(a.dataset.id,app.date);
      if(action==='deleteBlockDirect')openDeleteBlock(a.dataset.id,a.dataset.date);
      if(action==='closure')openClosure();
      if(action==='deleteClosure')saveClosure(null,a.dataset.id);
      if(action==='bellPreview')playPreview('/audio/preview-bell',a);
      if(action==='noticePreview')playPreview(`/occurrences/${a.dataset.id}/notices/${a.dataset.kind}/preview`,a);
      if(action==='simSwitch'){app.simSample=!app.simSample;loadSimulation()}
      if(action==='login')openLogin();
      if(action==='logout')logout();
      if(action==='changePassword'){a.closest('details').open=false;openPasswordChange()}
      if(action==='showMore'){app.noticeLimit+=12;render()}
      if(action==='stop')openStop(a.dataset.id);
      if(action==='checkUpdate')checkUpdate();
      if(action==='installUpdate')checkUpdate(true);
      if(action==='addSong')openAddSong();
      if(action==='musicRenewal')changeMusicRenewal();
      if(action==='restoreArchive')musicImport('/library/archive/restore',{id:a.dataset.id});
      if(action==='removeSong')openRemove(a.dataset.id);
      if(action==='restoreSong')updateSong(a.dataset.id,'restore');
      if(action==='calendarSync')syncCalendar();
      if(action==='calendarConnect')openCalendarConnect();
      if(action==='calendarClosure'){app.date=crDate(new Date());openClosure()}
      if(action.startsWith('test:'))testAudio(action.slice(5));
      if(action==='demoSwitch'&&!publicSite)location.href=DEMO?(location.protocol==='file:'?'index.html':'/'): '?demo=1';
      return;
    }
    const occurrence=e.target.closest('[data-occur-action]');
    if(occurrence){
      const {occurAction, id, noticeKind}=occurrence.dataset;
      if(occurAction==='move')openAction(occurAction,id);
      else if(occurAction!=='replay'||window.confirm(t("¿Volver a reproducir este aviso ahora en la escuela?")))
        changeOccurrence(occurAction,id,{noticeKind,featured:!!occurrence.closest('#today-status'),button:occurrence});
    }
  });
  function markInteraction(){app.lastInteraction=Date.now()}
  root.addEventListener('pointerdown',markInteraction,true);
  root.addEventListener('focusin',markInteraction);
  root.addEventListener('input',e=>{
    markInteraction();
    if(e.target.id==='audio-volume'){
      root.querySelector('#audio-volume-value').textContent=e.target.value+' %';
      if(isBellPreview(app.preview?.button))app.preview.audio.volume=Number(e.target.value)/100;
    }
    if(e.target.form?.id==='quick-week'){updateBellPreview(e.target.form);rememberQuickDraft(e.target.form)}
    if(e.target.id==='music-search'){app.musicSearch=e.target.value;filterMusic()}
  });
  root.addEventListener('change',e=>{
    if(e.target.form?.id==='quick-week'){
      updateBlockFields(e.target.form,e.target);
      updateBellPreview(e.target.form);
      rememberQuickDraft(e.target.form);
    }
    if(e.target.id==='audio-volume')saveVolume(e.target);
    if(e.target.id==='schedule-date'&&e.target.value){app.date=e.target.value;loadDate()}
    if(e.target.id==='music-genre'){app.musicGenre=e.target.value;filterMusic()}
    if(e.target.id==='sim-time'&&e.target.value){app.simTime=e.target.value;render()}
    if(e.target.id==='sim-date'&&e.target.value){app.simDate=e.target.value;if(DEMO)render();else loadSimulation()}
  });
  root.addEventListener('play',e=>{
    if(e.target.matches?.('.pilot-preview audio')){
      stopPreview();
      for(const audio of root.querySelectorAll('.pilot-preview audio'))if(audio!==e.target)audio.pause();
    }
  },true);
  root.addEventListener('error',e=>{
    if(e.target.matches?.('.pilot-preview audio'))e.target.parentElement.querySelector('[data-preview-error]').textContent=t("No se pudo abrir la muestra. Revisá la salida de sonido.");
  },true);
  function refreshWhenIdle() {
    if(document.visibilityState==='visible'&&Date.now()-app.lastInteraction>1500&&!app.busy&&!app.editing&&!app.volumeBusy&&!dialogRoot.firstChild&&!app.preview&&
       !document.activeElement?.matches('input,select,summary')&&!root.querySelector('.music-history[open]')&&
       !root.querySelector('.add-block-menu[open],.account-menu[open]')&&
       ![...root.querySelectorAll('.pilot-preview audio')].some(audio=>!audio.paused))load();
  }
  dialogRoot.addEventListener('change',e=>{
    if(e.target.form?.id==='music-source-form'&&['source','genre'].includes(e.target.name)){
      updateSourceOptions(e.target.form,e.target.name==='source');
    }
    if(e.target.name==='file'&&e.target.form?.id==='music-file-form'){
      const file=e.target.files[0];
      if(file&&!e.target.form.elements.title.value)e.target.form.elements.title.value=file.name.replace(/\.[^.]+$/,'').slice(0,160);
    }
    const form=e.target.closest('#block-form');
    if(e.target.name==='from'&&e.target.form?.id==='closure-form'&&e.target.form.elements.to.value<e.target.value)e.target.form.elements.to.value=e.target.value;
    if(!form)return;
    if(['signatureId','songId'].includes(e.target.name))stopPreview();
    if(e.target.name==='signatureId')form.dataset.signaturePicked='true';
    updateBlockFields(form,e.target);
    updateBellPreview(form);
  });
  dialogRoot.addEventListener('input',e=>{if(e.target.form?.id==='block-form')updateBellPreview(e.target.form)});
  dialogRoot.addEventListener('click',e=>{
    const button=e.target.closest('[data-act]');
    const action=button?.dataset.act;
    if(action==='closeModal'||e.target.classList.contains('modal-back')){closeModal();return}
    const form=e.target.closest('#block-form');
    if(action==='resetDate'&&form)saveBlock(form,'reset');
    if(action==='confirmRemove')updateSong(button.dataset.id,'remove');
    if(action==='openSongSource')openAddSong('source');
    if(action==='openSongFile')openAddSong('file');
    if(action==='calendarConnected'){closeModal();load()}
    if(action==='confirmAction'){e.preventDefault();const current=document.getElementById('action-form');if(current)actOnOccurrence(current)}
    if(action==='confirmStop')stopAudio(button);
    if(action==='previewBlockSignature'&&form){
      const id=form.elements.namedItem('signatureId').value||data().signatures?.items?.find(item=>item.active)?.id;
      if(id)playPreview(`/signatures/${encodeURIComponent(id)}/preview`,button);
    }
    if(action==='previewBlockSong'&&form){
      const id=data().library?.songs?.find(song=>song.id===form.elements.namedItem('songId').value)?.previewTrackId;
      playPreview(id?`/library/${encodeURIComponent(id)}/preview`:null,button);
    }
  });
  document.addEventListener('submit',e=>{
    if(e.target?.id==='action-form'){e.preventDefault();actOnOccurrence(e.target)}
    if(e.target?.id==='login-form'){e.preventDefault();login(e.target)}
    if(e.target?.id==='password-form'){e.preventDefault();changePassword(e.target)}
    if(e.target?.id==='block-form'){e.preventDefault();saveBlock(e.target,e.target.dataset.delete?'delete':null)}
    if(e.target?.id==='quick-week'){e.preventDefault();quickSave(e.target)}
    if(e.target?.id==='closure-form'){e.preventDefault();saveClosure(e.target)}
    if(e.target?.id==='music-file-form'){e.preventDefault();addSongFile(e.target)}
    if(e.target?.id==='music-source-form'){e.preventDefault();addSongSource(e.target)}
    if(e.target?.id==='renewal-form'){e.preventDefault();saveMusicRenewal(e.target)}
    if(e.target?.id==='calendar-connect-form'){e.preventDefault();prepareCalendar(e.target)}
  },true);
  const hintBox=document.createElement('div');
  hintBox.className='button-tooltip';
  hintBox.id='button-tooltip';
  hintBox.setAttribute('role','tooltip');
  hintBox.hidden=true;
  document.body.append(hintBox);
  let tooltipButton=null;
  let hintTimer;
  function hideHint(){
    clearTimeout(hintTimer);
    tooltipButton?.removeAttribute('aria-describedby');
    tooltipButton=null;
    hintBox.hidden=true;
  }
  function showHint(button){
    if(!button?.isConnected||!button.dataset.hint)return;
    tooltipButton=button;
    button.setAttribute('aria-describedby',hintBox.id);
    hintBox.textContent=button.dataset.hint;
    hintBox.hidden=false;
    const r=button.getBoundingClientRect();
    const x=Math.max(8,Math.min(r.left+(r.width-hintBox.offsetWidth)/2,window.innerWidth-hintBox.offsetWidth-8));
    const y=r.bottom+8+hintBox.offsetHeight<window.innerHeight?r.bottom+8:r.top-hintBox.offsetHeight-8;
    hintBox.style.left=x+'px';hintBox.style.top=Math.max(y,8)+'px';
  }
  function hintButton(event){return event.target.closest('.add-block-menu,.account-menu')?null:event.target.closest('button[data-hint], summary[data-hint]')}
  document.addEventListener('pointerover',event=>{
    const button=hintButton(event);
    if(!button||button.contains(event.relatedTarget)||event.pointerType==='touch')return;
    hideHint();hintTimer=setTimeout(()=>showHint(button),420);
  });
  document.addEventListener('pointerout',event=>{const button=hintButton(event);if(button&&!button.contains(event.relatedTarget))hideHint()});
  document.addEventListener('focusin',event=>{const button=hintButton(event);if(button?.matches(':focus-visible'))showHint(button)});
  document.addEventListener('focusout',hideHint);
  document.addEventListener('scroll',hideHint,true);
  document.addEventListener('click',e=>{
    const menus=root.querySelectorAll('.add-block-menu[open],.account-menu[open]');
    for(const item of menus)if(!item.contains(e.target))item.open=false;
    if(e.target.closest('.add-block-menu,.account-menu'))hideHint();
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    const menus=root.querySelectorAll('.add-block-menu[open],.account-menu[open]');
    const menu=[...menus].find(item=>item.contains(e.target))||menus[0];
    if(menu){
      menu.open=false;
      menu.querySelector('summary').focus();
      hideHint();
    }else if(!hintBox.hidden)hideHint();
    else if(dialogRoot.firstChild)closeModal();
  });
  setInterval(()=>{const c=document.getElementById('crclock');if(c)c.textContent=tFmt.format(new Date())},1000);
  if(DEMO){app.data=demoData();app.lastLoad=new Date();render()}else{render();load();setInterval(refreshWhenIdle,30000);setInterval(refreshToday,2500);
    setInterval(async()=>{if(app.page!=='updates'||app.updateBusy||dialogRoot.firstChild||
      !['installing','downloading'].includes(data().update?.job?.status))return;
      try{app.data.update=await getJSON('/updates');render()}catch{}
    },2500);document.addEventListener('visibilitychange',refreshWhenIdle)}
})();
