/* متابعة المبيعات — منطق التطبيق */
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const state = { session: null, profile: null, view: 'dashboard', currentClient: null };
const isOwner = () => state.profile && state.profile.role === 'owner';

/* ---------- أدوات ---------- */
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const localDate = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => localDate(new Date());
const thisMonth = () => today().slice(0, 7);
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : '');
  setTimeout(() => t.classList.add('hidden'), 2600); t.classList.remove('hidden');
}
function openModal(title, bodyHtml, onMount) {
  $('#modal-title').textContent = title; $('#modal-body').innerHTML = bodyHtml;
  $('#modal-backdrop').classList.remove('hidden');
  if (onMount) onMount($('#modal-body'));
}
function closeModal() { $('#modal-backdrop').classList.add('hidden'); }
$('#modal-close').onclick = closeModal;
$('#modal-backdrop').addEventListener('click', e => { if (e.target.id === 'modal-backdrop') closeModal(); });

const fmtDate = d => d ? new Date(d + 'T00:00:00').toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' }) : '—';
const STATUS_LABEL = { 'نشط': 'عميل حالي', 'محتمل': 'عميل محتمل', 'متوقف': 'متوقف' };
const fmtMonth = m => m ? new Date(m + '-01T00:00:00').toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long' }) : '—';
const PAY_BADGE = { 'مسدد': 'badge-green', 'سداد جزئي': 'badge-amber', 'متأخر': 'badge-red', 'قيد المتابعة': 'badge-blue' };
const DAYS_AR = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'صباح الخير' : h < 18 ? 'مساء الخير' : 'مساء النور'; };
const initial = n => (String(n || '').trim()[0] || '؟').toUpperCase();
const datePick = (id, label, type, val) => `<div class="datepick" data-for="${id}"><span class="dp-label">📅 ${label}</span><input type="${type}" id="${id}" value="${val}"></div>`;
function wireDatePicks() { document.querySelectorAll('.datepick').forEach(d => d.addEventListener('click', () => { const i = d.querySelector('input'); try { i.showPicker(); } catch (e) { i.focus(); } })); }
const PLAN_BADGE = { 'مخطط': 'badge-blue', 'تم': 'badge-green', 'ملغي': 'badge-gray' };

/* ---------- دخول ---------- */
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) await onSignedIn(session); else showLogin();
  sb.auth.onAuthStateChange(async (_e, s) => { if (s) await onSignedIn(s); });
}
function showLogin() { $('#pending-screen')?.remove(); $('#login-screen').classList.remove('hidden'); $('#app').classList.add('hidden'); }
async function onSignedIn(session) {
  if (state.session && state.session.user.id === session.user.id && state.profile) return;
  state.session = session;
  const { data: prof, error } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (error || !prof) { toast('لا يوجد ملف مستخدم لهذا الحساب', true); await sb.auth.signOut(); return; }
  state.profile = prof;
  if (prof.role !== 'owner' && prof.role !== 'manager') { showPending(prof); return; }
  $('#pending-screen')?.remove();
  $('#login-screen').classList.add('hidden'); $('#app').classList.remove('hidden');
  $('#user-chip').innerHTML = `${esc(prof.display_name)}<small>${prof.role === 'owner' ? 'المالك' : 'مدير'}</small>`;
  $('#role-banner').classList.toggle('hidden', prof.role === 'owner');
  renderTopbar(); setupJoinNav();
  showView(state.view || 'dashboard');
}
$('#login-btn').onclick = async () => {
  const email = $('#login-email').value.trim(), password = $('#login-password').value;
  $('#login-error').classList.add('hidden');
  if (!email || !password) return;
  $('#login-btn').disabled = true; $('#login-btn').textContent = '...جاري الدخول';
  const { error } = await sb.auth.signInWithPassword({ email, password });
  $('#login-btn').disabled = false; $('#login-btn').textContent = 'دخول';
  if (error) { const e = $('#login-error'); e.textContent = 'بيانات الدخول غير صحيحة'; e.classList.remove('hidden'); }
};
$('#login-password').addEventListener('keydown', e => { if (e.key === 'Enter') $('#login-btn').click(); });
$('#logout-btn').onclick = async () => { await sb.auth.signOut(); state.session = null; state.profile = null; showLogin(); };
$('#logout-btn2').onclick = () => $('#logout-btn').click();
$('#more-btn').onclick = e => { e.stopPropagation(); document.querySelector('.nav').classList.toggle('open'); };
document.addEventListener('click', () => document.querySelector('.nav')?.classList.remove('open'));

/* ---------- التنقل ---------- */
document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.onclick = () => showView(b.dataset.view));
function showView(view) {
  state.view = view;
  document.querySelectorAll('.nav-btn[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  document.querySelector('.nav')?.classList.remove('open');
  const sec = document.querySelector('.nav-secondary.active'); document.getElementById('more-btn')?.classList.toggle('active', !!sec);
  const v = $('#view'); v.innerHTML = '<div class="empty">...جاري التحميل</div>';
  ({ dashboard: renderDashboard, clients: renderClients, client: renderClientDetail,
     plan: renderPlan, report: renderReport, quantities: renderQuantities,
     payments: renderPayments, catalog: renderCatalog, analysis: renderAnalysis, endo: renderEndo }[view] || renderDashboard)();
}

/* Customer groups affect the customer overview only. Operational history keeps its site ID. */
function customerGroups(rows) {
  const rootOf = new Map(rows.map(c => [c.id, c]));
  const groups = new Map();
  for (const c of rows) {
    const linked = rootOf.get(c.parent_client_id);
    const root = linked && linked.id !== c.id && linked.parent_client_id == null ? linked : c;
    if (!groups.has(root.id)) groups.set(root.id, { root, sites: [] });
    groups.get(root.id).sites.push(c);
  }
  return [...groups.values()].map(g => ({ ...g, sites: [g.root, ...g.sites.filter(c => c.id !== g.root.id)],
    active: g.sites.some(c => c.status === 'نشط') }));
}

function siteLabel(site, sites) {
  if (!site.city || sites.filter(s => s.city === site.city).length > 1) return site.name;
  return site.city;
}

/* ---------- الرئيسية ---------- */
async function renderDashboard() {
  const weekAgo = localDate(new Date(Date.now() - 6 * 864e5));
  const [{ count: clientCount, error: clientCountError }, { data: weekVisits }, { data: todayPlan }, { data: late }, { data: upcoming }] = await Promise.all([
    sb.from('clients').select('id', { count: 'exact', head: true }).is('parent_client_id', null),
    sb.from('visits').select('visit_date').gte('visit_date', weekAgo),
    sb.from('visit_plan').select('*, clients(name, city)').eq('planned_date', today()).order('id'),
    sb.from('payments').select('id').eq('status', 'متأخر'),
    sb.from('visit_plan').select('*, clients(name, city)').eq('status', 'مخطط').gt('planned_date', today()).order('planned_date').limit(5),
  ]);
  const days = []; for (let i = 6; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5); days.push({ key: localDate(d), name: DAYS_AR[d.getDay()], n: 0 }); }
  (weekVisits || []).forEach(v => { const d = days.find(x => x.key === v.visit_date); if (d) d.n++; });
  const max = Math.max(1, ...days.map(d => d.n));
  const total = (todayPlan || []).length, done = (todayPlan || []).filter(p => p.status === 'تم').length;
  const row = (p, showDate) => `<div class="list-row"><div class="avatar">${esc(initial(p.clients?.name))}</div>
      <div class="lr-main"><b class="nm">${esc(p.clients?.name)}</b><small>${esc(p.clients?.city || '')}${p.purpose ? ' · ' + esc(p.purpose) : ''}${showDate ? ' · ' + fmtDate(p.planned_date) : ''}</small></div>
      <span class="badge ${p.status === 'تم' ? 'badge-green' : 'badge-orange'}">${p.status === 'تم' ? 'تمت الزيارة' : showDate ? 'مخططة' : 'زيارة اليوم'}</span></div>`;
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>${greet()}، ${esc((state.profile?.display_name || '').split(' ')[0])}</h2><div class="sub">${DAYS_AR[new Date().getDay()]} · ${fmtDate(today())}</div></div>
      ${isOwner() ? '<button class="btn btn-primary" data-go="report">＋ تقرير جديد</button>' : ''}</div>
    <div class="grid-stats">
      <div class="stat"><div class="lbl">زيارات اليوم</div><div class="num">${done} / ${total}</div><div class="hint ${total && done === total ? 'up' : ''}">${total ? Math.round(done / total * 100) + '٪ منجز' : 'لا زيارات مخططة اليوم'}</div></div>
      <div class="stat"><div class="lbl">زيارات آخر ٧ أيام</div><div class="num">${(weekVisits || []).length}</div><div class="hint">مسجلة في التقارير</div></div>
      <div class="stat"><div class="lbl">إجمالي العملاء</div><div class="num">${clientCountError ? '—' : clientCount ?? 0}</div><div class="hint">حاليون ومحتملون (الفروع ضمن العميل)</div></div>
      <div class="stat ${(late || []).length ? 'danger' : 'ok'}"><div class="lbl">حسابات متأخرة السداد</div><div class="num">${(late || []).length}</div><div class="hint ${(late || []).length ? 'down' : 'up'}">${(late || []).length ? 'تحتاج متابعة' : 'لا توجد متأخرات'}</div></div>
    </div>
    <div class="dash-grid">
      <div class="card"><h3>زيارات اليوم</h3>
        ${total ? todayPlan.map(p => row(p)).join('') : '<div class="empty">لا توجد زيارات مخططة اليوم</div>'}
        ${(upcoming || []).length ? `<div class="sub-title">القادمة</div>${upcoming.map(p => row(p, true)).join('')}` : ''}
      </div>
      <div class="card"><h3>نشاط الأسبوع</h3>
        ${days.map(d => `<div class="bar-row"><span class="bar-name">${d.name}</span><div class="bar"><i style="width:${Math.round(d.n / max * 100)}%"></i></div><span class="bar-n">${d.n}</span></div>`).join('')}
        ${isOwner() ? '<button class="btn btn-primary btn-block" style="margin-top:1rem" data-go="plan">＋ زيارة جديدة</button>' : ''}
      </div>
    </div>`;
  document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => showView(b.dataset.go));
}

/* ---------- العملاء ---------- */
async function renderClients() {
  const [{ data: clients }, { data: visits }, { data: payments }] = await Promise.all([
    sb.from('clients').select('*').order('name'),
    sb.from('visits').select('client_id, visit_date').order('visit_date', { ascending: false }),
    sb.from('payments').select('client_id, status').order('updated_at', { ascending: false }),
  ]);
  const lastVisit = {}, pay = {};
  (visits || []).forEach(v => { if (!lastVisit[v.client_id]) lastVisit[v.client_id] = v.visit_date; });
  (payments || []).forEach(p => { if (!pay[p.client_id]) pay[p.client_id] = p.status; });
  const groups = customerGroups(clients || []);
  const cur = groups.filter(g => g.active);
  const pros = groups.filter(g => !g.active);
  if (!state.clientTab) state.clientTab = 'current';
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>العملاء</h2><div class="sub">${cur.length} عميل حالي · ${pros.length} عميل محتمل</div></div>
      ${isOwner() ? '<div class="row" style="flex:0"><button class="btn btn-ghost" id="export-xlsx">⬇️ تصدير Excel</button><button class="btn btn-primary" id="add-client">＋ عميل جديد</button></div>' : ''}</div>
    <div class="tabs">
      <button class="tab-btn ${state.clientTab === 'current' ? 'active' : ''}" data-tab="current">العملاء الحاليون <span class="tab-count">${cur.length}</span></button>
      <button class="tab-btn ${state.clientTab === 'prospect' ? 'active' : ''}" data-tab="prospect">العملاء المحتملون <span class="tab-count">${pros.length}</span></button>
    </div>
    <div class="toolbar"><input type="search" id="client-search" placeholder="🔍 بحث بالاسم أو المدينة..."></div>
    <div class="card table-wrap"><table>
      <thead><tr><th>الاسم</th><th>المدينة</th><th>النوع</th><th>آخر زيارة</th><th>حالة السداد</th></tr></thead>
      <tbody id="clients-tbody"></tbody>
    </table></div>`;
  const draw = q => {
    const base = state.clientTab === 'current' ? cur : pros;
    const query = q.toLocaleLowerCase();
    const list = base.filter(g => !query || g.sites.some(c => (c.name + ' ' + (c.city || '')).toLocaleLowerCase().includes(query)));
    const emptyMsg = state.clientTab === 'current' ? 'لا يوجد عملاء حاليون' : 'لا يوجد عملاء محتملون';
    $('#clients-tbody').innerHTML = list.length ? list.map(({ root: c, sites }) => `
      <tr class="clickable" data-id="${c.id}" data-customer-sites="${sites.length}">
        <td><b>${esc(c.name)}</b>${sites.length > 1 ? `<div class="muted">${sites.length} مواقع · ${sites.map(site => `<button type="button" class="btn btn-ghost btn-sm open-site" data-site-id="${site.id}" aria-label="${esc(site.name)}">${esc(siteLabel(site, sites))}</button>`).join(' ')}</div>` : (c.status === 'متوقف' ? ' <span class="badge badge-gray">متوقف</span>' : '')}</td><td>${sites.length > 1 ? esc([...new Set(sites.map(site => site.city).filter(Boolean))].join(' · ') || '—') : esc(c.city || '—')}</td>
        <td><span class="badge ${c.client_type === 'حكومي' ? 'badge-blue' : 'badge-teal'}">${esc(c.client_type)}</span></td>
        <td>${sites.length > 1 ? (fmtDate(sites.map(site => lastVisit[site.id]).filter(Boolean).sort().at(-1))) : (lastVisit[c.id] ? fmtDate(lastVisit[c.id]) : '<span class="muted">لا زيارات</span>')}</td>
        <td>${sites.length > 1 ? '<span class="muted">حسب الفرع</span>' : (pay[c.id] ? `<span class="badge ${PAY_BADGE[pay[c.id]]}">${esc(pay[c.id])}</span>` : '<span class="muted">—</span>')}</td>
      </tr>`).join('') : `<tr><td colspan="5" class="empty">${q ? 'لا توجد نتائج' : emptyMsg}</td></tr>`;
    document.querySelectorAll('#clients-tbody tr.clickable').forEach(tr =>
      tr.onclick = () => { state.currentClient = tr.dataset.id; showView('client'); });
    document.querySelectorAll('#clients-tbody .open-site').forEach(b => b.onclick = e => {
      e.stopPropagation(); state.currentClient = b.dataset.siteId; showView('client');
    });
  };
  draw('');
  document.querySelectorAll('.tab-btn').forEach(b => b.onclick = () => {
    state.clientTab = b.dataset.tab;
    document.querySelectorAll('.tab-btn').forEach(x => x.classList.toggle('active', x === b));
    draw($('#client-search').value.trim());
  });
  $('#client-search').oninput = e => draw(e.target.value.trim());
  if (isOwner()) { $('#add-client').onclick = () => clientForm(null); $('#export-xlsx').onclick = exportCustomersExcel; }
}

function clientForm(c) {
  openModal(c ? 'تعديل عميل' : 'عميل جديد', `
    <label>اسم العميل *</label><input id="f-name" value="${esc(c?.name || '')}">
    <div class="row">
      <div><label>المدينة</label><input id="f-city" value="${esc(c?.city || '')}"></div>
      <div><label>النوع</label><select id="f-type">
        <option ${c?.client_type === 'خاص' ? 'selected' : ''}>خاص</option>
        <option ${c?.client_type === 'حكومي' ? 'selected' : ''}>حكومي</option></select></div>
    </div>
    <label>الحالة — «نشط» يظهر في العملاء الحاليين، و«محتمل» أو «متوقف» في المحتملين</label><select id="f-status">
      ${['نشط', 'محتمل', 'متوقف'].map(s => `<option ${c?.status === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
    <label>ملاحظات</label><textarea id="f-notes" rows="2">${esc(c?.notes || '')}</textarea>
    <div class="modal-actions">
      <button class="btn btn-primary" id="f-save">حفظ</button>
      <button class="btn btn-ghost" id="f-cancel">إلغاء</button>
    </div>`, () => {
    $('#f-cancel').onclick = closeModal;
    $('#f-save').onclick = async () => {
      const name = $('#f-name').value.trim(); if (!name) return toast('الاسم مطلوب', true);
      const row = { name, city: $('#f-city').value.trim(), client_type: $('#f-type').value, status: $('#f-status').value, notes: $('#f-notes').value.trim(), updated_at: new Date().toISOString() };
      const { error } = c ? await sb.from('clients').update(row).eq('id', c.id) : await sb.from('clients').insert(row);
      if (error) return toast('تعذر الحفظ: ' + error.message, true);
      closeModal(); toast('تم الحفظ ✓');
      state.view === 'client' ? renderClientDetail() : renderClients();
    };
  });
}

/* ---------- صفحة العميل ---------- */
async function renderClientDetail() {
  const id = state.currentClient;
  const [{ data: c }, { data: contacts }, { data: visits }, { data: pays }, { data: notes }, { data: qty }, { data: items }, { data: orders }] = await Promise.all([
    sb.from('clients').select('*').eq('id', id).single(),
    sb.from('contacts').select('*').eq('client_id', id).order('id'),
    sb.from('visits').select('*').eq('client_id', id).order('visit_date', { ascending: false }).order('id', { ascending: false }),
    sb.from('payments').select('*').eq('client_id', id).order('updated_at', { ascending: false }),
    sb.from('notes').select('*').eq('client_id', id).order('created_at', { ascending: false }),
    sb.from('quantities').select('*, items(name)').eq('client_id', id).order('month', { ascending: false }),
    sb.from('items').select('*').order('name'),
    sb.from('client_orders').select('*, client_order_items(*)').eq('client_id', id).order('order_date', { ascending: false }).order('id', { ascending: false }),
  ]);
  if (!c) { toast('العميل غير موجود', true); return showView('clients'); }
  const rootId = c.parent_client_id ?? c.id;
  const [{ data: profs }, { data: relatedSites }] = await Promise.all([
    sb.from('profiles').select('id, display_name'),
    sb.from('clients').select('id, name, city').or(`id.eq.${rootId},parent_client_id.eq.${rootId}`).order('id'),
  ]);
  if (String(state.currentClient) !== String(id) || state.view !== 'client') return;
  const otherSites = (relatedSites || []).filter(site => site.id !== c.id);
  const pmap = {}; (profs || []).forEach(p => pmap[p.id] = p.display_name);
  const lastV = (visits || [])[0];
  $('#view').innerHTML = `
    <div class="page-head">
      <div><button class="btn btn-ghost btn-sm" id="back">→ رجوع للعملاء</button></div>
      ${isOwner() ? `<div class="row" style="flex:0"><button class="btn btn-ghost btn-sm" id="move-client">${c.status === 'نشط' ? '🎯 نقل إلى المحتملين' : '✅ نقل إلى الحاليين'}</button>
        <button class="btn btn-ghost btn-sm" id="edit-client">✏️ تعديل</button>
        <button class="btn btn-danger btn-sm" id="del-client">🗑️ حذف</button></div>` : ''}
    </div>
    <div class="card">
      <div class="client-head"><h2>${esc(c.name)}</h2>
        <span class="badge ${c.client_type === 'حكومي' ? 'badge-blue' : 'badge-teal'}">${esc(c.client_type)}</span></div>
      <div class="kv">
        <div><small>المدينة</small><b>${esc(c.city || '—')}</b></div>
        <div><small>الحالة</small><b>${esc(STATUS_LABEL[c.status] || c.status || '—')}</b></div>
        <div><small>آخر زيارة</small><b>${lastV ? fmtDate(lastV.visit_date) : 'لا زيارات'}</b></div>
        <div><small>حالة السداد</small><b>${(pays || [])[0] ? esc(pays[0].status) : '—'}</b></div>
      </div>
      ${c.notes ? `<p class="muted" style="margin-top:.7rem">${esc(c.notes)}</p>` : ''}
      ${otherSites.length ? `<div class="muted" style="margin-top:.7rem">مواقع أخرى لنفس العميل: ${otherSites.map(site => `<button type="button" class="btn btn-ghost btn-sm related-site" data-site-id="${site.id}">${esc(siteLabel(site, relatedSites))}</button>`).join(' ')}</div>` : ''}
    </div>

    <div class="card"><h3>👥 جهات التواصل ${isOwner() ? '<button class="btn btn-ghost btn-sm" id="add-contact">＋ إضافة</button>' : ''}</h3>
      ${(contacts || []).length ? `<div class="table-wrap"><table><thead><tr><th>الاسم</th><th>الدور</th><th>الجوال</th><th>البريد</th>${isOwner() ? '<th></th>' : ''}</tr></thead><tbody>
        ${contacts.map(t => `<tr><td><b>${esc(t.name)}</b></td><td>${esc(t.role)}</td><td dir="ltr" style="text-align:right">${esc(t.phone)}</td><td dir="ltr" style="text-align:right">${esc(t.email)}</td>
          ${isOwner() ? `<td><button class="icon-btn del-contact" data-id="${t.id}">🗑️</button></td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">لا توجد جهات تواصل</div>'}
    </div>

    <div class="card"><h3>🕒 الزيارات ${isOwner() ? '<button class="btn btn-ghost btn-sm" id="add-visit">＋ تسجيل زيارة</button>' : ''}</h3>
      ${(visits || []).length ? visits.map(v => `
        <div class="visit-box"><h4>${fmtDate(v.visit_date)}</h4><p>${esc(v.summary)}</p>
          ${v.outcome ? `<div class="outcome">النتيجة: ${esc(v.outcome)}</div>` : ''}
          ${isOwner() ? `<button class="btn btn-danger btn-sm del-visit" data-id="${v.id}" style="margin-top:.4rem">حذف</button>` : ''}</div>`).join('')
        : '<div class="empty">لا توجد زيارات مسجلة</div>'}
    </div>

    <div class="card"><h3>🧾 الطلبات ${isOwner() ? '<button class="btn btn-primary btn-sm" id="add-order">＋ تسجيل طلب</button>' : ''}</h3>
      ${(orders || []).length ? orders.map(o => { const its = o.client_order_items || []; const priced = its.filter(i => i.unit_price != null); const tot = priced.reduce((s, i) => s + Number(i.quantity) * Number(i.unit_price), 0);
        return `<div class="order-box"><div class="order-head"><b>${fmtDate(o.order_date)}</b><span class="muted">${its.length} صنف</span>
          ${isOwner() ? `<button class="icon-btn del-order" data-id="${o.id}" aria-label="حذف الطلب">🗑️</button>` : ''}</div>
          <table class="order-table"><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr></thead><tbody>
          ${its.map(i => `<tr><td>${esc(i.product_name)}</td><td><b>${Number(i.quantity)}</b></td><td>${i.unit_price != null ? Number(i.unit_price) : '—'}</td></tr>`).join('')}</tbody></table>
          ${priced.length ? `<div class="order-total">إجمالي الأصناف المسعّرة: <b>${tot}</b></div>` : ''}
          ${o.note ? `<div class="muted">${esc(o.note)}</div>` : ''}</div>`; }).join('')
        : '<div class="empty">لا توجد طلبات مسجلة</div>'}
    </div>

    <div class="card"><h3>📦 الكميات الشهرية</h3>
      ${(qty || []).length ? `<div class="table-wrap"><table><thead><tr><th>الشهر</th><th>الصنف</th><th>الكمية</th></tr></thead><tbody>
        ${qty.slice(0, 30).map(q => `<tr><td>${fmtMonth(q.month)}</td><td>${esc(q.items?.name)}</td><td><b>${q.quantity}</b></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty">لا توجد كميات مسجلة — تُدار من صفحة الكميات الشهرية</div>'}
    </div>

    <div class="card"><h3>💳 السداد ${isOwner() ? '<button class="btn btn-ghost btn-sm" id="add-pay">＋ تحديث حالة</button>' : ''}</h3>
      ${(pays || []).length ? pays.map(p => `
        <div class="note-item"><span class="badge ${PAY_BADGE[p.status] || 'badge-gray'}">${esc(p.status)}</span>
          ${p.month ? ` <b>${fmtMonth(p.month)}</b>` : ''} <span class="muted">· ${new Date(p.updated_at).toLocaleDateString('ar-EG-u-nu-latn')}</span>
          ${p.note ? `<div>${esc(p.note)}</div>` : ''}</div>`).join('')
        : '<div class="empty">لا توجد سجلات سداد</div>'}
    </div>

    <div class="card"><h3>📝 الملاحظات</h3>
      <div class="row" style="align-items:flex-end">
        <div style="flex:4"><input id="note-body" placeholder="أضف ملاحظة..."></div>
        <div style="flex:0"><button class="btn btn-primary" id="add-note">إضافة</button></div>
      </div>
      <div style="margin-top:1rem">
      ${(notes || []).length ? notes.map(n => `
        <div class="note-item"><div class="meta">${esc(pmap[n.author_id] || '—')} · ${new Date(n.created_at).toLocaleString('ar-EG-u-nu-latn')}</div>${esc(n.body)}</div>`).join('')
        : '<div class="empty">لا توجد ملاحظات</div>'}
      </div>
    </div>`;

  $('#back').onclick = () => showView('clients');
  document.querySelectorAll('.related-site').forEach(b => b.onclick = () => {
    state.currentClient = b.dataset.siteId; showView('client');
  });
  $('#add-note').onclick = async () => {
    const body = $('#note-body').value.trim(); if (!body) return;
    const { error } = await sb.from('notes').insert({ client_id: id, author_id: state.session.user.id, body });
    if (error) return toast('تعذرت الإضافة: ' + error.message, true);
    toast('تمت الإضافة ✓'); renderClientDetail();
  };
  if (!isOwner()) return;
  $('#move-client').onclick = async () => {
    const ns = c.status === 'نشط' ? 'محتمل' : 'نشط';
    const { error } = await sb.from('clients').update({ status: ns, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return toast('تعذر النقل: ' + error.message, true);
    toast(ns === 'نشط' ? 'نُقل إلى العملاء الحاليين ✓' : 'نُقل إلى العملاء المحتملين ✓'); renderClientDetail();
  };
  $('#edit-client').onclick = () => clientForm(c);
  $('#del-client').onclick = () => confirmBox('حذف العميل؟', 'سيُحذف العميل وكل بياناته (زيارات، كميات، سداد). لا يمكن التراجع.', async () => {
    const { error } = await sb.from('clients').delete().eq('id', id);
    if (error) return toast('تعذر الحذف: ' + error.message, true);
    toast('تم الحذف'); showView('clients');
  });
  $('#add-contact').onclick = () => {
    openModal('جهة تواصل جديدة', `
      <label>الاسم *</label><input id="fc-name">
      <div class="row"><div><label>الدور (مشتريات، مستودع، طبيب...)</label><input id="fc-role"></div>
      <div><label>الجوال</label><input id="fc-phone" dir="ltr"></div></div>
      <label>البريد</label><input id="fc-email" dir="ltr">
      <div class="modal-actions"><button class="btn btn-primary" id="fc-save">حفظ</button><button class="btn btn-ghost" onclick="document.querySelector('#modal-close').click()">إلغاء</button></div>`, () => {
      $('#fc-save').onclick = async () => {
        const name = $('#fc-name').value.trim(); if (!name) return toast('الاسم مطلوب', true);
        const { error } = await sb.from('contacts').insert({ client_id: id, name, role: $('#fc-role').value.trim(), phone: $('#fc-phone').value.trim(), email: $('#fc-email').value.trim() });
        if (error) return toast('تعذر الحفظ: ' + error.message, true);
        closeModal(); toast('تم الحفظ ✓'); renderClientDetail();
      };
    });
  };
  document.querySelectorAll('.del-contact').forEach(b => b.onclick = async () => {
    await sb.from('contacts').delete().eq('id', b.dataset.id); toast('تم الحذف'); renderClientDetail();
  });
  $('#add-visit').onclick = () => {
    openModal('تسجيل زيارة', `
      <label>التاريخ</label><input type="date" id="fv-date" value="${today()}">
      <label>ملخص الزيارة *</label><textarea id="fv-summary" rows="4" placeholder="من قابلت، ماذا حدث..."></textarea>
      <label>النتيجة / الخطوة التالية</label><input id="fv-outcome">
      <div class="modal-actions"><button class="btn btn-primary" id="fv-save">حفظ</button><button class="btn btn-ghost" onclick="document.querySelector('#modal-close').click()">إلغاء</button></div>`, () => {
      $('#fv-save').onclick = async () => {
        const summary = $('#fv-summary').value.trim(); if (!summary) return toast('الملخص مطلوب', true);
        const { error } = await sb.from('visits').insert({ client_id: id, visit_date: $('#fv-date').value || today(), summary, outcome: $('#fv-outcome').value.trim(), created_by: state.session.user.id });
        if (error) return toast('تعذر الحفظ: ' + error.message, true);
        closeModal(); toast('تم التسجيل ✓'); renderClientDetail();
      };
    });
  };
  document.querySelectorAll('.del-visit').forEach(b => b.onclick = async () => {
    await sb.from('visits').delete().eq('id', b.dataset.id); toast('تم الحذف'); renderClientDetail();
  });
  $('#add-order').onclick = async () => {
    const { data: cp } = await sb.from('catalog_products').select('id, data').order('id');
    const prods = (cp || []).map(r => r.data);
    const rowHtml = () => `<div class="oi-row"><select class="oi-prod"><option value="">اختر المنتج…</option>${prods.map((p, i) => `<option value="${i}">${esc(p.brand)} · ${esc(p.name)}</option>`).join('')}<option value="other">منتج آخر (اكتبه)…</option></select>
      <select class="oi-size hidden"></select><input class="oi-other hidden" placeholder="اسم المنتج">
      <input class="oi-qty" type="number" min="1" step="any" placeholder="الكمية" inputmode="decimal"><input class="oi-price" type="number" min="0" step="any" placeholder="السعر (اختياري)" inputmode="decimal"><button type="button" class="icon-btn oi-rm" aria-label="حذف">✕</button></div>`;
    const wireRow = r => {
      const sel = r.querySelector('.oi-prod'), sz = r.querySelector('.oi-size'), ot = r.querySelector('.oi-other');
      sel.onchange = () => {
        sz.classList.add('hidden'); ot.classList.add('hidden'); sz.innerHTML = '';
        if (sel.value === 'other') ot.classList.remove('hidden');
        else if (sel.value !== '') {
          const sizes = String(prods[+sel.value].sizes || '').split(',').map(s => s.trim()).filter(Boolean);
          if (sizes.length) { sz.innerHTML = '<option value="">الحجم…</option>' + sizes.map(s => `<option>${esc(s)}</option>`).join(''); sz.classList.remove('hidden'); }
        }
      };
    };
    const lineName = r => { const v = r.querySelector('.oi-prod').value; if (v === 'other') return r.querySelector('.oi-other').value.trim(); if (v === '') return ''; const p = prods[+v]; const s = r.querySelector('.oi-size').value; return p.name + (s ? ' ' + s : ''); };
    openModal('تسجيل طلب جديد', `
      <label>تاريخ الطلب</label><input type="date" id="fo-date" value="${today()}">
      <label>الأصناف</label><div id="oi-rows">${rowHtml()}</div>
      <button type="button" class="btn btn-ghost btn-sm" id="oi-add" style="margin-top:.5rem">＋ صنف آخر</button>
      <label>ملاحظة</label><input id="fo-note">
      <div class="modal-actions"><button class="btn btn-primary" id="fo-save">حفظ الطلب</button><button class="btn btn-ghost" onclick="document.querySelector('#modal-close').click()">إلغاء</button></div>`, () => {
      const wire = () => document.querySelectorAll('.oi-rm').forEach(b => b.onclick = () => { if (document.querySelectorAll('.oi-row').length > 1) b.parentElement.remove(); });
      wire(); document.querySelectorAll('.oi-row').forEach(wireRow);
      $('#oi-add').onclick = () => { $('#oi-rows').insertAdjacentHTML('beforeend', rowHtml()); wire(); wireRow(document.querySelector('#oi-rows').lastElementChild); };
      $('#fo-save').onclick = async () => {
        const lines = [...document.querySelectorAll('.oi-row')].map(r => ({ name: lineName(r), q: r.querySelector('.oi-qty').value, p: r.querySelector('.oi-price').value })).filter(l => l.name || l.q);
        if (!lines.length) return toast('أضف صنفًا واحدًا على الأقل', true);
        if (lines.some(l => !l.name || !(Number(l.q) > 0))) return toast('كل صنف يحتاج اسمًا وكمية أكبر من صفر', true);
        $('#fo-save').disabled = true;
        const { data: o, error } = await sb.from('client_orders').insert({ client_id: id, order_date: $('#fo-date').value || today(), note: $('#fo-note').value.trim() }).select('id').single();
        if (error) { $('#fo-save').disabled = false; return toast('تعذر الحفظ: ' + error.message, true); }
        const { error: e2 } = await sb.from('client_order_items').insert(lines.map(l => ({ order_id: o.id, product_name: l.name, quantity: Number(l.q), unit_price: l.p === '' ? null : Number(l.p) })));
        if (e2) { await sb.from('client_orders').delete().eq('id', o.id); $('#fo-save').disabled = false; return toast('تعذر حفظ الأصناف: ' + e2.message, true); }
        closeModal(); toast('تم تسجيل الطلب ✓'); renderClientDetail();
      };
    });
  };
  document.querySelectorAll('.del-order').forEach(b => b.onclick = () => confirmBox('حذف الطلب؟', 'سيُحذف الطلب وأصنافه.', async () => {
    const { error } = await sb.from('client_orders').delete().eq('id', b.dataset.id);
    if (error) return toast('تعذر الحذف: ' + error.message, true);
    toast('تم الحذف'); renderClientDetail();
  }));
  $('#add-pay').onclick = () => {
    openModal('تحديث حالة السداد', `
      <label>الشهر (اختياري)</label><input type="month" id="fp-month">
      <label>الحالة</label><select id="fp-status">${Object.keys(PAY_BADGE).map(s => `<option>${s}</option>`).join('')}</select>
      <label>ملاحظة</label><input id="fp-note">
      <div class="modal-actions"><button class="btn btn-primary" id="fp-save">حفظ</button><button class="btn btn-ghost" onclick="document.querySelector('#modal-close').click()">إلغاء</button></div>`, () => {
      $('#fp-save').onclick = async () => {
        const { error } = await sb.from('payments').insert({ client_id: id, month: $('#fp-month').value || '', status: $('#fp-status').value, note: $('#fp-note').value.trim(), updated_at: new Date().toISOString() });
        if (error) return toast('تعذر الحفظ: ' + error.message, true);
        closeModal(); toast('تم الحفظ ✓'); renderClientDetail();
      };
    });
  };
}

function confirmBox(title, msg, onYes) {
  openModal(title, `<p style="line-height:1.8">${esc(msg)}</p>
    <div class="modal-actions"><button class="btn btn-danger" id="cb-yes">تأكيد الحذف</button>
    <button class="btn btn-ghost" id="cb-no">إلغاء</button></div>`, () => {
    $('#cb-no').onclick = closeModal;
    $('#cb-yes').onclick = async () => { closeModal(); await onYes(); };
  });
}

/* ---------- خطة الزيارات ---------- */
async function renderPlan() {
  const [{ data: plan }, { data: clients }] = await Promise.all([
    sb.from('visit_plan').select('*, clients(name, city)').order('planned_date').order('id'),
    sb.from('clients').select('id, name').order('name'),
  ]);
  const tab = state.planTab || 'today';
  const t0 = today(), wk = localDate(new Date(Date.now() + 6 * 864e5));
  const list = (plan || []).filter(p => tab === 'all' ? true : tab === 'week' ? (p.planned_date >= t0 && p.planned_date <= wk) : p.planned_date === t0);
  const tabs = [['today', 'اليوم'], ['week', 'الأسبوع'], ['all', 'الكل']];
  const STAT = { 'مخطط': 'مخططة', 'تم': 'تمت', 'ملغي': 'ملغاة' };
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>خطة الزيارات</h2><div class="sub">${list.length} زيارة · ${tabs.find(t => t[0] === tab)[1]}</div></div>
      ${isOwner() ? '<button class="btn btn-primary" id="add-plan">＋ إضافة زيارة</button>' : ''}</div>
    <div class="tabs">${tabs.map(([k, n]) => `<button class="tab-btn ${tab === k ? 'active' : ''}" data-ptab="${k}">${n}</button>`).join('')}</div>
    <div class="plan-list">
      ${list.length ? list.map(p => { const late = p.planned_date < t0 && p.status === 'مخطط'; return `
        <div class="plan-item ${p.status === 'تم' ? 'is-done' : ''}">
          <span class="dot ${p.status === 'تم' ? 'done' : ''}"></span>
          <div class="pi-main"><b class="nm">${esc(p.clients?.name)}</b><small>${esc(p.clients?.city || '')}${p.purpose ? ' · ' + esc(p.purpose) : ''}</small></div>
          <div class="pi-date">${fmtDate(p.planned_date)}</div>
          <span class="badge ${PLAN_BADGE[p.status]}">${late ? 'فائتة' : STAT[p.status] || esc(p.status)}</span>
          ${isOwner() ? `<div class="pi-actions">${p.status === 'مخطط' ? `<button class="btn btn-primary btn-sm plan-done" data-id="${p.id}">تمت ✓</button>` : ''}
            <button class="icon-btn plan-del" data-id="${p.id}" aria-label="حذف">🗑️</button></div>` : ''}
        </div>`; }).join('') : '<div class="card"><div class="empty">لا توجد زيارات في هذه الفترة</div></div>'}
    </div>`;
  document.querySelectorAll('[data-ptab]').forEach(b => b.onclick = () => { state.planTab = b.dataset.ptab; renderPlan(); });
  if (!isOwner()) return;
  $('#add-plan').onclick = () => {
    if (!(clients || []).length) return toast('أضف عميلًا أولًا', true);
    openModal('زيارة مخططة جديدة', `
      <label>العميل</label><select id="fp-client">${clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <label>التاريخ</label><input type="date" id="fp-date" value="${today()}">
      <label>الغرض</label><input id="fp-purpose" placeholder="متابعة، تسليم، تحصيل...">
      <div class="modal-actions"><button class="btn btn-primary" id="fp-save">حفظ</button><button class="btn btn-ghost" onclick="document.querySelector('#modal-close').click()">إلغاء</button></div>`, () => {
      $('#fp-save').onclick = async () => {
        const { error } = await sb.from('visit_plan').insert({ client_id: $('#fp-client').value, planned_date: $('#fp-date').value, purpose: $('#fp-purpose').value.trim() });
        if (error) return toast('تعذر الحفظ: ' + error.message, true);
        closeModal(); toast('تمت الإضافة ✓'); renderPlan();
      };
    });
  };
  document.querySelectorAll('.plan-done').forEach(b => b.onclick = async () => {
    await sb.from('visit_plan').update({ status: 'تم' }).eq('id', b.dataset.id); toast('تم ✓'); renderPlan();
  });
  document.querySelectorAll('.plan-del').forEach(b => b.onclick = async () => {
    await sb.from('visit_plan').delete().eq('id', b.dataset.id); toast('تم الحذف'); renderPlan();
  });
}

/* ---------- التقرير اليومي ---------- */
async function renderReport() {
  if (state.reportMode === 'month') return renderMonthReport();
  return renderDayReport();
}
const reportTabs = mode => `<div class="tabs"><button class="tab-btn ${mode === 'day' ? 'active' : ''}" data-rmode="day">تقرير يومي</button><button class="tab-btn ${mode === 'month' ? 'active' : ''}" data-rmode="month">تقرير شهري</button></div>`;
const wireReportTabs = () => document.querySelectorAll('[data-rmode]').forEach(b => b.onclick = () => { state.reportMode = b.dataset.rmode; renderReport(); });
function reportRegions(visits) {
  const cityRegions = {
    'الرياض': 'الرياض', 'الخرج': 'الرياض', 'الدرعية': 'الرياض',
    'القصيم': 'القصيم', 'بريدة': 'القصيم', 'عنيزة': 'القصيم',
    'المنطقة الشرقية': 'الشرقية', 'الشرقية': 'الشرقية', 'الدمام': 'الشرقية',
    'الخبر': 'الشرقية', 'الظهران': 'الشرقية', 'الأحساء': 'الشرقية',
    'الجبيل': 'الشرقية', 'القطيف': 'الشرقية', 'الخفجي': 'الشرقية',
    'رأس تنورة': 'الشرقية', 'سيهات': 'الشرقية', 'صفوى': 'الشرقية'
  };
  const places = visits.map(v => (v.clients?.city || '').trim());
  const regions = [...new Set(places.map(city => Object.hasOwn(cityRegions, city) ? cityRegions[city] : '').filter(Boolean))];
  if (!regions.length) return 'غير محددة';
  if (places.some(city => !Object.hasOwn(cityRegions, city))) regions.push('غير محددة لبعض السجلات');
  return regions.join('، ');
}

async function renderMonthReport() {
  const month = $('#report-month')?.value || state.reportMonth || thisMonth();
  state.reportMonth = month;
  const last = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const { data: visits } = await sb.from('visits').select('*, clients(name, city)').gte('visit_date', month + '-01').lte('visit_date', month + '-' + String(last).padStart(2, '0')).order('visit_date').order('id');
  const vs = visits || [];
  const days = {}; vs.forEach(v => (days[v.visit_date] = days[v.visit_date] || []).push(v));
  const byClient = {}; vs.forEach(v => { const n = v.clients?.name || '—'; byClient[n] = (byClient[n] || 0) + 1; });
  const top = Object.entries(byClient).sort((x, y) => y[1] - x[1]);
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>التقرير الشهري</h2><div class="sub">زيارات شهر ${fmtMonth(month)}</div></div>
      <div class="head-actions">${datePick('report-month', fmtMonth(month), 'month', month)}<button class="btn btn-primary" id="print-report">🖨️ طباعة</button></div></div>
    ${reportTabs('month')}
    <div class="grid-stats three"><div class="stat"><div class="lbl">إجمالي الزيارات</div><div class="num">${vs.length}</div></div><div class="stat"><div class="lbl">عملاء تمت زيارتهم</div><div class="num">${Object.keys(byClient).length}</div></div><div class="stat"><div class="lbl">أيام عمل</div><div class="num">${Object.keys(days).length}</div></div></div>
    <div class="report-doc">
      <div class="r-head"><h2>تقرير الزيارات الشهري</h2><div class="meta"><span>الشهر: ${fmtMonth(month)}</span><span>المنطقة: ${esc(reportRegions(visits || []))}</span><span>إعداد: محمد حسن</span></div></div>
      ${top.length ? `<div class="month-sum">${top.map(([n, c]) => `<span class="badge badge-gray"><span class="nm">${esc(n)}</span> · ${c}</span>`).join(' ')}</div>` : ''}
      ${Object.keys(days).length ? Object.keys(days).sort().map(d => `<h3 class="day-h">${DAYS_AR[new Date(d + 'T00:00:00').getDay()]} · ${fmtDate(d)}</h3>${days[d].map(v => `
        <div class="visit-box"><h4><span class="nm">${esc(v.clients?.name)}</span></h4><p>${esc(v.summary)}</p>${v.outcome ? `<div class="outcome">النتيجة: ${esc(v.outcome)}</div>` : ''}</div>`).join('')}`).join('')
        : '<div class="empty">لا توجد زيارات مسجلة في هذا الشهر</div>'}
    </div>`;
  wireDatePicks(); wireReportTabs(); $('#report-month').onchange = renderMonthReport;
  $('#print-report').onclick = () => window.print();
}
async function renderDayReport() {
  const date = $('#report-date')?.value || today();
  const { data: visits } = await sb.from('visits').select('*, clients(name, city)').eq('visit_date', date).order('id');
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>التقرير اليومي</h2><div class="sub">تقرير زيارات يوم محدد</div></div>
      <div class="head-actions">${datePick('report-date', fmtDate(date), 'date', date)}
      <button class="btn btn-primary" id="print-report">🖨️ طباعة</button></div></div>
    ${reportTabs('day')}
    <div class="grid-stats three"><div class="stat"><div class="lbl">الزيارات</div><div class="num">${(visits || []).length}</div></div><div class="stat"><div class="lbl">العملاء</div><div class="num">${new Set((visits || []).map(v => v.client_id)).size}</div></div><div class="stat"><div class="lbl">اليوم</div><div class="num sm">${DAYS_AR[new Date(date + 'T00:00:00').getDay()]}</div></div></div>
    <div class="report-doc">
      <div class="r-head"><h2>تقرير الزيارات اليومي</h2>
        <div class="meta"><span>التاريخ: ${fmtDate(date)}</span><span>المنطقة: ${esc(reportRegions(visits || []))}</span><span>إعداد: محمد حسن</span></div></div>
      ${(visits || []).length ? visits.map(v => `
        <div class="visit-box"><h4>${esc(v.clients?.name)}</h4><p>${esc(v.summary)}</p>
          ${v.outcome ? `<div class="outcome">النتيجة: ${esc(v.outcome)}</div>` : ''}</div>`).join('')
        : '<div class="empty">لا توجد زيارات مسجلة في هذا اليوم</div>'}
    </div>`;
  wireDatePicks(); wireReportTabs(); $('#report-date').onchange = renderReport;
  $('#print-report').onclick = () => window.print();
}

/* ---------- الكميات الشهرية ---------- */
async function renderQuantities() {
  const month = $('#qty-month')?.value || thisMonth();
  const [{ data: clients }, { data: items }, { data: qty }] = await Promise.all([
    sb.from('clients').select('id, name').order('name'),
    sb.from('items').select('*').order('name'),
    sb.from('quantities').select('*').eq('month', month),
  ]);
  const map = {}; (qty || []).forEach(q => map[q.client_id + '_' + q.item_id] = q);
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>الكميات الشهرية</h2><div class="sub">كميات كل عميل حسب الصنف — بدون أسعار</div></div>
      ${datePick('qty-month', fmtMonth(month), 'month', month)}</div>
    <div class="card">
      <h3>🧾 الأصناف ${isOwner() ? `<span class="row" style="flex:0;display:inline-flex;vertical-align:middle">
        <input id="new-item" placeholder="صنف جديد" style="width:180px;display:inline-block">
        <button class="btn btn-ghost btn-sm" id="add-item">＋ إضافة</button></span>` : ''}</h3>
      ${(items || []).length ? items.map(i => `<span class="badge badge-gray" style="margin-left:.4rem">${esc(i.name)}${isOwner() ? ` <a href="#" class="del-item" data-id="${i.id}" style="color:#b91c1c;text-decoration:none"> ✕</a>` : ''}</span>`).join('') : '<div class="empty">لا توجد أصناف — أضف الأصناف أولًا</div>'}
    </div>
    <div class="card table-wrap">
      ${(clients || []).length && (items || []).length ? `<table><thead><tr><th>العميل</th>${items.map(i => `<th>${esc(i.name)}</th>`).join('')}</tr></thead><tbody>
        ${clients.map(c => `<tr><td><b>${esc(c.name)}</b></td>
          ${items.map(i => { const q = map[c.id + '_' + i.id]; return isOwner()
            ? `<td><input class="qty-input" type="number" min="0" data-c="${c.id}" data-i="${i.id}" value="${q ? q.quantity : ''}" placeholder="—"></td>`
            : `<td style="text-align:center">${q ? q.quantity : '—'}</td>`; }).join('')}</tr>`).join('')}
      </tbody></table>` : '<div class="empty">أضف عملاء وأصنافًا لعرض الجدول</div>'}
    </div>`;
  $('#qty-month').onchange = renderQuantities;
  if (!isOwner()) return;
  $('#add-item').onclick = async () => {
    const name = $('#new-item').value.trim(); if (!name) return;
    const { error } = await sb.from('items').insert({ name });
    if (error) return toast('تعذرت الإضافة: ' + error.message, true);
    toast('تمت الإضافة ✓'); renderQuantities();
  };
  document.querySelectorAll('.del-item').forEach(b => b.onclick = async e => {
    e.preventDefault();
    await sb.from('items').delete().eq('id', b.dataset.id); toast('تم الحذف'); renderQuantities();
  });
  document.querySelectorAll('.qty-input').forEach(inp => inp.onchange = async () => {
    const val = inp.value === '' ? null : Number(inp.value);
    const c = inp.dataset.c, i = inp.dataset.i;
    if (val === null) { await sb.from('quantities').delete().eq('client_id', c).eq('item_id', i).eq('month', month); return; }
    const { error } = await sb.from('quantities').upsert({ client_id: c, item_id: i, month, quantity: val }, { onConflict: 'client_id,item_id,month' });
    if (error) return toast('تعذر الحفظ: ' + error.message, true);
    toast('تم الحفظ ✓');
  });
}

/* ---------- السداد ---------- */
async function renderPayments() {
  const [{ data: clients }, { data: pays }] = await Promise.all([
    sb.from('clients').select('id, name, city').order('name'),
    sb.from('payments').select('*').order('updated_at', { ascending: false }),
  ]);
  const latest = {}; (pays || []).forEach(p => { if (!latest[p.client_id]) latest[p.client_id] = p; });
  const filter = $('#pay-filter')?.value || '';
  const rows = (clients || []).map(c => ({ c, p: latest[c.id] }))
    .filter(r => !filter || (r.p && r.p.status === filter) || (filter === 'بدون سجل' && !r.p));
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>حالة السداد</h2><div class="sub">آخر حالة سداد مسجلة لكل عميل</div></div>
      <select id="pay-filter" style="width:auto"><option value="">الكل</option>
        ${Object.keys(PAY_BADGE).concat('بدون سجل').map(s => `<option ${filter === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
    <div class="card table-wrap"><table>
      <thead><tr><th>العميل</th><th>المدينة</th><th>الحالة</th><th>الشهر</th><th>آخر تحديث</th><th>ملاحظة</th></tr></thead><tbody>
      ${rows.length ? rows.map(({ c, p }) => `<tr class="clickable" data-id="${c.id}">
        <td><b>${esc(c.name)}</b></td><td>${esc(c.city || '—')}</td>
        <td>${p ? `<span class="badge ${PAY_BADGE[p.status]}">${esc(p.status)}</span>` : '<span class="muted">بدون سجل</span>'}</td>
        <td>${p?.month ? fmtMonth(p.month) : '—'}</td>
        <td class="muted">${p ? new Date(p.updated_at).toLocaleDateString('ar-EG-u-nu-latn') : '—'}</td>
        <td>${esc(p?.note || '')}</td></tr>`).join('') : '<tr><td colspan="6" class="empty">لا توجد نتائج</td></tr>'}
      </tbody></table></div>`;
  $('#pay-filter').onchange = renderPayments;
  document.querySelectorAll('tr.clickable').forEach(tr => tr.onclick = () => { state.currentClient = tr.dataset.id; showView('client'); });
}

/* ---------- تحليل البيانات ---------- */
const REGION_OF = c => (c === 'المنطقة الشرقية' || c === 'الأحساء') ? 'الشرقية' : 'الوسطى';
const WEEKS_PER_MONTH = 4.33, SESSIONS_PER_SLOT_WEEK = 6, SESSIONS_PER_PATIENT_WEEK = 3;
const numAfter = (t, label) => { const m = String(t || '').match(new RegExp(label + '\\s*:\\s*(\\d+)')); return m ? +m[1] : null; };
const strAfter = (t, label) => { const m = String(t || '').match(new RegExp(label + '\\s*:\\s*([^|\\n]+)')); return m ? m[1].trim() : ''; };
async function renderAnalysis() {
  $('#view').innerHTML = '<div class="empty">جارِ التحليل…</div>';
  const [{ data: clients }, { data: oitems }] = await Promise.all([
    sb.from('clients').select('id, name, city, status, notes').order('name'),
    sb.from('client_order_items').select('product_name, quantity'),
  ]);
  const rows = (clients || []).map(c => {
    const machines = numAfter(c.notes, 'عدد الأجهزة'), shifts = numAfter(c.notes, 'عدد الورديات');
    const ok = machines != null && shifts != null;
    const sessions = ok ? Math.round(machines * shifts * SESSIONS_PER_SLOT_WEEK * WEEKS_PER_MONTH) : null;
    const patients = ok ? machines * shifts * (SESSIONS_PER_SLOT_WEEK / SESSIONS_PER_PATIENT_WEEK) : null;
    return { id: c.id, name: c.name, city: c.city, region: REGION_OF(c.city), machines, shifts, ok, sessions, patients, file: strAfter(c.notes, 'حالة الملف'), cons: strAfter(c.notes, 'المستهلكات المستخدمة') };
  });
  const have = rows.filter(r => r.ok).sort((x, y) => y.sessions - x.sessions);
  const third = Math.max(1, Math.ceil(have.length / 3));
  have.forEach((r, i) => r.opp = i < third ? 'عالية' : i < third * 2 ? 'متوسطة' : 'منخفضة');
  const tot = have.reduce((s, r) => s + r.sessions, 0);
  const mkRegion = (g, test, sub) => {
    const rs = rows.filter(test), hv = rs.filter(r => r.ok);
    const s = hv.reduce((a, r) => a + r.sessions, 0);
    return { g, sub, n: rs.length, known: hv.length, machines: hv.reduce((a, r) => a + r.machines, 0), s, share: tot ? s / tot : 0, high: hv.filter(r => r.opp === 'عالية').length };
  };
  const regions = [mkRegion('الوسطى', r => r.region === 'الوسطى'), mkRegion('الرياض', r => r.city === 'الرياض', true), mkRegion('الشرقية', r => r.region === 'الشرقية')];
  regions.forEach(r => r.rate = r.share >= 0.4 ? 'عالية' : r.share >= 0.15 ? 'متوسطة' : 'منخفضة');
  const fmt = n => Number(n).toLocaleString('ar-EG-u-nu-latn');
  const OB = { 'عالية': 'badge-green', 'متوسطة': 'badge-amber', 'منخفضة': 'badge-gray' };
  const ord = {}; (oitems || []).forEach(i => ord[i.product_name] = (ord[i.product_name] || 0) + Number(i.quantity));
  const ordList = Object.entries(ord).sort((a, b) => b[1] - a[1]);
  const missing = rows.filter(r => !r.ok).length;
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>تحليل البيانات</h2><div class="sub">تقدير الاستهلاك وفرصة الربح من بيانات العملاء</div></div></div>
    <div class="grid-stats">
      <div class="stat"><div class="lbl">عملاء بياناتهم كاملة</div><div class="num">${have.length} / ${rows.length}</div><div class="hint">${missing} بدون عدد أجهزة أو ورديات</div></div>
      <div class="stat"><div class="lbl">جلسات غسيل شهريًا</div><div class="num">${fmt(tot)}</div><div class="hint">تقدير إجمالي لكل العملاء</div></div>
      <div class="stat"><div class="lbl">فلاتر / شهر</div><div class="num">${fmt(tot)}</div><div class="hint">فلتر لكل جلسة</div></div>
      <div class="stat ok"><div class="lbl">عملاء فرصتهم عالية</div><div class="num">${have.filter(r => r.opp === 'عالية').length}</div><div class="hint up">أعلى ثلث استهلاكًا</div></div>
    </div>
    <div class="card"><h3>🗺️ المناطق</h3>
      <div class="table-wrap"><table><thead><tr><th>المنطقة</th><th>العملاء</th><th>أجهزة</th><th>جلسات / شهر</th><th>النسبة</th><th>عملاء فرصة عالية</th><th>الفرصة</th></tr></thead><tbody>
      ${regions.map(r => `<tr class="${r.sub ? 'sub-row' : ''}"><td>${r.sub ? '↳ ' : ''}<b>${r.g}</b></td><td>${r.n} <span class="muted">(${r.known} بياناتهم كاملة)</span></td><td>${fmt(r.machines)}</td><td>${fmt(r.s)}</td>
        <td><div class="bar" style="min-width:90px"><i style="width:${Math.round(r.share * 100)}%"></i></div> ${Math.round(r.share * 100)}٪</td><td>${r.high}</td><td><span class="badge ${OB[r.rate]}">${r.rate}</span></td></tr>`).join('')}
      </tbody></table></div>
      <p class="muted" style="margin-top:.6rem">الوسطى = الرياض والقصيم والخرج (الرياض معروضة كصف فرعي داخلها). الشرقية = المنطقة الشرقية والأحساء.</p></div>
    <div class="card"><h3>📦 الاستهلاك الإجمالي الشهري المقدّر (كل العملاء)</h3>
      <div class="table-wrap"><table><thead><tr><th>الصنف</th><th>الكمية / شهر</th><th>الأساس</th></tr></thead><tbody>
        <tr><td>فلاتر الغسيل (Dialyzers)</td><td><b>${fmt(tot)}</b></td><td>١ لكل جلسة</td></tr>
        <tr><td>خطوط الدم (Blood lines)</td><td><b>${fmt(tot)}</b></td><td>١ لكل جلسة</td></tr>
        <tr><td>إبر الفستولا (AVF needles)</td><td><b>${fmt(tot * 2)}</b></td><td>٢ لكل جلسة (الذراعان)</td></tr>
        <tr><td>محلول / بودرة البيكربونات</td><td><b>${fmt(tot)}</b></td><td>١ لكل جلسة</td></tr>
      </tbody></table></div>
      <h3 style="margin-top:1.2rem">🧾 الطلبات المسجلة فعلًا</h3>
      ${ordList.length ? `<div class="table-wrap"><table><thead><tr><th>الصنف</th><th>إجمالي الكمية</th></tr></thead><tbody>${ordList.map(([n, q]) => `<tr><td>${esc(n)}</td><td><b>${fmt(q)}</b></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">لا توجد طلبات مسجلة بعد</div>'}
    </div>
    <div class="card"><h3>👥 تحليل كل عميل</h3>
      <div class="toolbar"><input type="search" id="an-search" placeholder="🔍 بحث بالاسم..."><select id="an-reg" style="max-width:160px"><option value="">كل المناطق</option><option value="الوسطى">الوسطى (كلها)</option><option value="الرياض">الرياض فقط</option><option value="الشرقية">الشرقية</option></select></div>
      <div class="table-wrap"><table><thead><tr><th>العميل</th><th>المنطقة</th><th>أجهزة</th><th>ورديات</th><th>مرضى (تقدير)</th><th>جلسات / شهر</th><th>الفرصة</th><th>الوضع</th></tr></thead><tbody id="an-body"></tbody></table></div>
      <p class="muted" style="margin-top:.6rem">طريقة الحساب: كل جهاز يعمل (عدد الورديات) في اليوم، ٦ أيام في الأسبوع، بطاقة كاملة. جلسات الشهر = أجهزة × ورديات × ٦ × ٤٫٣٣. المريض يحضر ٣ مرات أسبوعيًا، فالمرضى = أجهزة × ورديات × ٢. هذا أقصى استهلاك نظري. الاستهلاك الفعلي أقل حسب نسبة التشغيل. الفرصة: أعلى ثلث جلسات = عالية، الثلث الأوسط = متوسطة، الأخير = منخفضة. لا توجد أسعار في النظام، فالفرصة تقاس بالحجم لا بالهامش.</p></div>`;
  const draw = () => {
    const q = $('#an-search').value.trim().toLowerCase(), g = $('#an-reg').value;
    const list = rows.filter(r => (!g || (g === 'الرياض' ? r.city === 'الرياض' : r.region === g)) && (!q || r.name.toLowerCase().includes(q))).sort((x, y) => (y.sessions ?? -1) - (x.sessions ?? -1));
    $('#an-body').innerHTML = list.map(r => `<tr class="clickable" data-id="${r.id}"><td><b class="nm">${esc(r.name)}</b></td><td>${r.city === 'الرياض' ? 'الوسطى · الرياض' : r.region}</td><td>${r.machines ?? '—'}</td><td>${r.shifts ?? '—'}</td><td>${r.ok ? fmt(r.patients) : '—'}</td><td>${r.ok ? fmt(r.sessions) : '—'}</td>
      <td>${r.ok ? `<span class="badge ${OB[r.opp]}">${r.opp}</span>` : '<span class="badge badge-gray">بيانات ناقصة</span>'}</td><td class="muted">${esc(r.file || '—')}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">لا نتائج</td></tr>';
    document.querySelectorAll('#an-body tr.clickable').forEach(tr => tr.onclick = () => { state.currentClient = tr.dataset.id; showView('client'); });
  };
  draw(); $('#an-search').oninput = draw; $('#an-reg').onchange = draw;
}

/* ---------- تصدير بيانات العملاء إلى Excel (للمالك فقط) ---------- */
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function xesc(v) {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function xlCol(i) { let s = ''; i += 1; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }

function xlSheet(rows, widths) {
  const cols = Math.max(1, ...rows.map(r => r.length));
  const colXml = (widths || []).map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('');
  const rowXml = rows.map((r, ri) => {
    const cells = [];
    for (let ci = 0; ci < cols; ci++) {
      const v = r[ci], ref = xlCol(ci) + (ri + 1), style = ri === 0 ? ' s="1"' : '';
      if (v === null || v === undefined || v === '') { cells.push(`<c r="${ref}"${style}/>`); continue; }
      if (typeof v === 'number' && Number.isFinite(v)) { cells.push(`<c r="${ref}"${style}><v>${v}</v></c>`); continue; }
      cells.push(`<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`);
    }
    return `<row r="${ri + 1}">${cells.join('')}</row>`;
  }).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:${xlCol(cols - 1)}${Math.max(1, rows.length)}"/><sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${colXml ? `<cols>${colXml}</cols>` : ''}<sheetData>${rowXml}</sheetData></worksheet>`;
}

const XL_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEDEDED"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

const XL_CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; } return t; })();
function xlCrc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = XL_CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function xlZip(files) {
  const enc = new TextEncoder(), chunks = [], central = [];
  const now = new Date();
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = enc.encode(f.body), crc = xlCrc32(data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true);
    lh.setUint16(8, 0, true); lh.setUint16(10, time, true); lh.setUint16(12, date, true);
    lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    chunks.push(new Uint8Array(lh.buffer), name, data);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true); cd.setUint16(12, time, true); cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, data.length, true); cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true); cd.setUint16(30, 0, true); cd.setUint16(32, 0, true);
    cd.setUint16(34, 0, true); cd.setUint16(36, 0, true); cd.setUint32(38, 0, true); cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = central.reduce((s, a) => s + a.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(4, 0, true); eocd.setUint16(6, 0, true);
  eocd.setUint16(8, files.length, true); eocd.setUint16(10, files.length, true);
  eocd.setUint32(12, cdSize, true); eocd.setUint32(16, offset, true); eocd.setUint16(20, 0, true);
  return new Blob([...chunks, ...central, new Uint8Array(eocd.buffer)], { type: XLSX_MIME });
}

function xlWorkbook(sheets) {
  const n = sheets.length, files = [];
  files.push({ name: '[Content_Types].xml', body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>` });
  files.push({ name: '_rels/.rels', body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
  files.push({ name: 'xl/workbook.xml', body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${xesc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>` });
  files.push({ name: 'xl/_rels/workbook.xml.rels', body: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  files.push({ name: 'xl/styles.xml', body: XL_STYLES });
  sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, body: xlSheet(s.rows, s.widths) }));
  return xlZip(files);
}

async function exportCustomersExcel() {
  if (!isOwner()) return; /* الميزة للمالك فقط */
  const btn = $('#export-xlsx');
  if (btn) { btn.disabled = true; btn.textContent = '...جاري التجهيز'; }
  try {
    const [cl, ct, vs, py, od, qt] = await Promise.all([
      sb.from('clients').select('*').order('name'),
      sb.from('contacts').select('*').order('id'),
      sb.from('visits').select('*').order('visit_date', { ascending: false }).order('id', { ascending: false }),
      sb.from('payments').select('*').order('updated_at', { ascending: false }),
      sb.from('client_orders').select('*, client_order_items(*)').order('order_date', { ascending: false }).order('id', { ascending: false }),
      sb.from('quantities').select('*, items(name)').order('month', { ascending: false }),
    ]);
    const failed = [cl, ct, vs, py, od, qt].find(r => r.error);
    if (failed) throw failed.error;
    const clients = cl.data || [], contacts = ct.data || [], visits = vs.data || [],
      pays = py.data || [], orders = od.data || [], qty = qt.data || [];
    const nameOf = new Map(clients.map(c => [c.id, c.name]));
    const lastVisit = new Map(), visitCount = new Map(), payOf = new Map(), contactCount = new Map();
    visits.forEach(v => { if (!lastVisit.has(v.client_id)) lastVisit.set(v.client_id, v.visit_date); visitCount.set(v.client_id, (visitCount.get(v.client_id) || 0) + 1); });
    pays.forEach(p => { if (!payOf.has(p.client_id)) payOf.set(p.client_id, p); });
    contacts.forEach(t => contactCount.set(t.client_id, (contactCount.get(t.client_id) || 0) + 1));

    const clientRows = [['الاسم', 'المدينة', 'النوع', 'الحالة', 'العميل الرئيسي', 'آخر زيارة', 'حالة السداد', 'عدد الزيارات', 'عدد جهات التواصل', 'الملاحظات']];
    clients.forEach(c => clientRows.push([c.name || '', c.city || '', c.client_type || '', STATUS_LABEL[c.status] || c.status || '',
      c.parent_client_id ? (nameOf.get(c.parent_client_id) || '') : '',
      lastVisit.get(c.id) || '', (payOf.get(c.id) || {}).status || '', visitCount.get(c.id) || 0, contactCount.get(c.id) || 0, c.notes || '']));

    const contactRows = [['العميل', 'الاسم', 'الدور', 'الجوال', 'البريد']];
    contacts.forEach(t => contactRows.push([nameOf.get(t.client_id) || '', t.name || '', t.role || '', t.phone || '', t.email || '']));

    const visitRows = [['العميل', 'التاريخ', 'ملخص الزيارة', 'النتيجة']];
    visits.forEach(v => visitRows.push([nameOf.get(v.client_id) || '', v.visit_date || '', v.summary || '', v.outcome || '']));

    const orderRows = [['العميل', 'التاريخ', 'الصنف', 'الكمية', 'سعر الوحدة', 'ملاحظة الطلب']];
    orders.forEach(o => {
      const its = o.client_order_items || [];
      if (!its.length) orderRows.push([nameOf.get(o.client_id) || '', o.order_date || '', '', '', '', o.note || '']);
      its.forEach(i => orderRows.push([nameOf.get(o.client_id) || '', o.order_date || '', i.product_name || '',
        i.quantity != null ? Number(i.quantity) : '', i.unit_price != null ? Number(i.unit_price) : '', o.note || '']));
    });

    const qtyRows = [['العميل', 'الشهر', 'الصنف', 'الكمية']];
    qty.forEach(q => qtyRows.push([nameOf.get(q.client_id) || '', q.month || '', (q.items && q.items.name) || '', q.quantity != null ? Number(q.quantity) : '']));

    const payRows = [['العميل', 'الشهر', 'الحالة', 'ملاحظة', 'آخر تحديث']];
    pays.forEach(p => payRows.push([nameOf.get(p.client_id) || '', p.month || '', p.status || '', p.note || '', (p.updated_at || '').slice(0, 10)]));

    const blob = xlWorkbook([
      { name: 'العملاء', rows: clientRows, widths: [34, 16, 10, 14, 28, 13, 13, 11, 13, 50] },
      { name: 'جهات التواصل', rows: contactRows, widths: [30, 26, 20, 18, 30] },
      { name: 'الزيارات', rows: visitRows, widths: [30, 13, 60, 40] },
      { name: 'الطلبات', rows: orderRows, widths: [30, 13, 28, 10, 12, 30] },
      { name: 'الكميات الشهرية', rows: qtyRows, widths: [30, 11, 28, 10] },
      { name: 'السداد', rows: payRows, widths: [30, 11, 14, 34, 13] },
    ]);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `بيانات-العملاء-${today()}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('تم تجهيز ملف Excel ✓');
  } catch (e) {
    toast('تعذر تجهيز الملف: ' + (e && e.message ? e.message : 'خطأ'), true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '⬇️ تصدير Excel'; }
  }
}

boot();


/* ---------- الكتالوج (خطوط الحماية 2025-2026) ---------- */
const BROCHURE = {
  0: [['WEGO Low flux series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=16']],
  1: [['WEGO Low flux high performance series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=8']],
  2: [['WEGO Middle flux series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=7']],
  3: [['WEGO High flux series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=5']],
  4: [['WEGO HDF series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=6']],
  5: [['WEGO EH series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=4']],
  7: [['WEGO Solisent series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=30']],
  8: [['WEGO Solisent series', 'https://www.wego-healthcare.com/en/index/Product/info.html?cate=24&id=30']],
  17: [['Sanxin Hemodialysis tubing set', 'https://www.sanxinmedtec.com/tubing-set-for-hemodialysis-product/']],
  18: [['Sanxin Hemodialysis powder', 'https://www.sanxinmedtec.com/hemodialysis-powder-product/']],
  20: [['Sanxin AV fistula needle', 'https://www.sanxinmedtec.com/disposable-av-fistula-needle-for-hemodialysis-use-product/']],
};
const WEGO_CAT_PDF = 'https://wegomedical.com/wp-content/uploads/2024/09/WEGO-Medical-Catalog.pdf';

async function renderCatalog() {
  $('#view').innerHTML = '<div class="empty">جارِ التحميل…</div>';
  const { data: rows, error: cerr } = await sb.from('catalog_products').select('id, data').order('id');
  if (cerr) { $('#view').innerHTML = '<div class="empty">تعذر تحميل الكتالوج</div>'; return; }
  const PRODUCTS = (rows || []).map(r => ({ ...r.data, _id: r.id }));
  const groups = {};
  PRODUCTS.forEach(p => { (groups[p.group] = groups[p.group] || []).push(p); });
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>كتالوج خطوط الحماية 2025-2026</h2><div class="sub">${PRODUCTS.length} صنف · <bdi>WEGO</bdi> / <bdi>SANXIN</bdi></div></div></div>
    <div class="toolbar"><input type="search" id="cat-search" placeholder="🔍 بحث بالاسم أو المقاس..."></div>
    <div id="cat-list"></div>`;
  const draw = q => {
    q = (q || '').trim().toLowerCase();
    const html = Object.entries(groups).map(([g, list]) => {
      const f = list.filter(p => !q || (p.name + ' ' + p.name_ar + ' ' + p.sizes + ' ' + p.brand).toLowerCase().includes(q));
      if (!f.length) return '';
      return `<div class="cat-group">${esc(g)}</div><div class="cat-grid">${f.map(p => `
        <div class="cat-card clickable" data-pid="${p._id}" tabindex="0" role="button">
          <div class="cat-img"><img src="${p.src}" alt="${esc(p.name)}" loading="lazy"></div>
          <div class="cat-body">
            <div class="cat-badges"><span class="brand-tag">${esc(p.brand)}</span>${p.note ? `<span class="soon-tag">${esc(p.note)}</span>` : ''}</div>
            <div class="cat-name">${esc(p.name)}</div>
            <div class="cat-ar">${esc(p.name_ar)}</div>
            ${p.sizes ? `<div class="cat-sizes">Sizes: ${esc(p.sizes)}</div>` : ''}
            <div class="cat-feat">${esc(p.features)}</div>
          </div></div>`).join('')}</div>`;
    }).join('');
    $('#cat-list').innerHTML = html || '<div class="empty">لا نتائج</div>';
    document.querySelectorAll('.cat-card[data-pid]').forEach(el => el.onclick = () => {
      const p = PRODUCTS.find(x => String(x._id) === el.dataset.pid); if (!p) return;
      const links = BROCHURE[p._id] || [];
      openModal(p.name, `<div class="bro"><div class="bro-img"><img src="${p.src}" alt="${esc(p.name)}"></div>
        <div class="cat-badges"><span class="brand-tag">${esc(p.brand)}</span>${p.note ? `<span class="soon-tag">${esc(p.note)}</span>` : ''}</div>
        <div class="cat-ar">${esc(p.name_ar)}</div>
        ${p.sizes ? `<div class="cat-sizes">Sizes: ${esc(p.sizes)}</div>` : ''}
        <p class="cat-feat" style="margin:.6rem 0">${esc(p.features)}</p>
        <div class="bro-links">${links.length ? links.map(([t, u]) => `<a class="btn btn-primary" target="_blank" rel="noopener noreferrer" href="${u}">📄 ${esc(t)} (الصفحة الرسمية)</a>`).join('') : '<div class="muted">لا يوجد رابط رسمي موثّق لهذا الصنف بعد.</div>'}
        ${p.brand === 'WEGO' ? `<a class="btn btn-ghost" target="_blank" rel="noopener noreferrer" href="${WEGO_CAT_PDF}">كتالوج WEGO الرسمي (PDF)</a>` : ''}</div></div>`);
    });
  };
  draw('');
  $('#cat-search').oninput = e => draw(e.target.value);
}

/* ---------- صيانة المناظير الطبية ---------- */
const ENDO_STATUS = ['مستلم', 'قيد الفحص', 'قيد الإصلاح', 'بانتظار قطع غيار', 'جاهز للتسليم', 'تم التسليم'];
const ENDO_BADGE = { 'مستلم': 'badge-gray', 'قيد الفحص': 'badge-blue', 'قيد الإصلاح': 'badge-amber', 'بانتظار قطع غيار': 'badge-red', 'جاهز للتسليم': 'badge-teal', 'تم التسليم': 'badge-green' };
const ENDO_DEVICES = ['منظار معدة', 'منظار قولون', 'منظار اثني عشر (ERCP)', 'منظار قصبات', 'منظار تنبيب', 'منظار حنجرة', 'منظار أنف وأذن', 'منظار مريء', 'منظار أمعاء دقيقة', 'منظار بالموجات فوق الصوتية (EUS)', 'منظار مسالك بولية', 'منظار مثانة', 'منظار حالب', 'منظار رحم', 'منظار مفاصل', 'منظار جراحي (بطن)', 'معالج صور / مصدر ضوء', 'أخرى'];
const ENDO_SERVICES = ['صيانة دورية', 'إصلاح', 'فحص وتقييم', 'استبدال قطع', 'معايرة'];
const isHabib = n => /habib|الحبيب/i.test(n || '');
const isEndoOpen = j => j.status !== 'تم التسليم';
const isEndoLate = j => isEndoOpen(j) && j.expected_date && j.expected_date < today();
async function renderEndo() {
  const [{ data: jobs }, { data: clients }] = await Promise.all([
    sb.from('endoscope_jobs').select('*, clients(name)').order('received_date', { ascending: false }).order('id', { ascending: false }),
    sb.from('clients').select('id, name').order('name'),
  ]);
  state.endoClients = clients || [];
  const all = jobs || [];
  const fs = $('#endo-status')?.value || '', fc = $('#endo-client')?.value || '';
  const rows = all.filter(j => (!fs || j.status === fs) && (!fc || String(j.client_id) === fc));
  const open = all.filter(isEndoOpen), late = all.filter(isEndoLate);
  const habib = all.filter(j => isHabib(j.clients?.name)), habibOpen = habib.filter(isEndoOpen);
  const hosp = [...new Set(all.map(j => j.client_id).filter(Boolean))];
  const jobRow = j => `<tr class="clickable" data-id="${j.id}"><td><b class="nm">${esc(j.clients?.name || '—')}</b>${isHabib(j.clients?.name) ? ' <span class="badge badge-orange">رئيسي</span>' : ''}</td>
    <td>${esc(j.device_type)}<div class="muted">${esc([j.model, j.serial_no && 'SN ' + j.serial_no].filter(Boolean).join(' · '))}</div></td>
    <td>${esc(j.service_type)}</td><td><span class="badge ${ENDO_BADGE[j.status] || 'badge-gray'}">${esc(j.status)}</span>${isEndoLate(j) ? ' <span class="badge badge-red">متأخر</span>' : ''}</td>
    <td>${fmtDate(j.received_date)}</td><td>${j.delivered_date ? fmtDate(j.delivered_date) : (j.expected_date ? 'متوقع ' + fmtDate(j.expected_date) : '—')}</td></tr>`;
  $('#view').innerHTML = `
    <div class="page-head"><div><h2>صيانة المناظير الطبية</h2><div class="sub">متابعة أجهزة المناظير المستلمة للصيانة وحالتها</div></div>
      ${isOwner() ? '<button class="btn btn-primary" id="endo-add">＋ جهاز جديد</button>' : ''}</div>
    <div class="grid-stats"><div class="stat"><div class="lbl">إجمالي الأجهزة</div><div class="num">${all.length}</div></div>
      <div class="stat"><div class="lbl">قيد العمل</div><div class="num">${open.length}</div></div>
      <div class="stat ${late.length ? 'danger' : 'ok'}"><div class="lbl">متأخرة عن الموعد</div><div class="num">${late.length}</div></div>
      <div class="stat"><div class="lbl">مستشفيات</div><div class="num">${hosp.length}</div></div></div>
    <div class="card endo-feature"><div class="ef-head"><div><span class="badge badge-orange">أهم عميل للصيانة</span><h3 class="nm">سليمان الحبيب</h3></div>
      <div class="ef-nums"><div><b>${habibOpen.length}</b><span>قيد العمل</span></div><div><b>${habib.length}</b><span>إجمالي</span></div></div></div>
      ${habibOpen.length ? `<div class="table-wrap"><table><tbody>${habibOpen.map(jobRow).join('')}</tbody></table></div>` : '<div class="empty">لا توجد أجهزة قيد العمل لسليمان الحبيب حاليًا</div>'}</div>
    <div class="filters"><select id="endo-status" style="width:auto"><option value="">كل الحالات</option>${ENDO_STATUS.map(s => `<option ${fs === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="endo-client" style="width:auto"><option value="">كل المستشفيات</option>${hosp.map(id => `<option value="${id}" ${fc === String(id) ? 'selected' : ''}>${esc(all.find(j => j.client_id === id)?.clients?.name || '')}</option>`).join('')}</select></div>
    <div class="card table-wrap"><table><thead><tr><th>المستشفى</th><th>الجهاز</th><th>نوع الخدمة</th><th>الحالة</th><th>الاستلام</th><th>التسليم</th></tr></thead><tbody>
      ${rows.length ? rows.map(jobRow).join('') : '<tr><td colspan="6" class="empty">لا توجد أجهزة مسجلة بعد. اضغط «جهاز جديد» لإضافة أول جهاز.</td></tr>'}</tbody></table></div>`;
  $('#endo-status').onchange = renderEndo; $('#endo-client').onchange = renderEndo;
  if (isOwner()) { $('#endo-add').onclick = () => endoForm(null); document.querySelectorAll('#view tr.clickable').forEach(tr => tr.onclick = () => endoForm(all.find(j => String(j.id) === tr.dataset.id))); }
}
function endoForm(j) {
  const opt = (arr, v) => arr.map(s => `<option ${v === s ? 'selected' : ''}>${s}</option>`).join('');
  const habibId = (state.endoClients.find(c => isHabib(c.name)) || {}).id;
  const cur = j ? j.client_id : habibId;
  openModal(j ? 'تعديل بيانات الجهاز' : 'جهاز جديد للصيانة', `
    <label>المستشفى *</label><select id="e-client"><option value="">اختر المستشفى</option>${state.endoClients.map(c => `<option value="${c.id}" ${cur === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
    <div class="row"><div><label>نوع الجهاز</label><select id="e-dev">${opt(ENDO_DEVICES, j?.device_type)}</select></div>
      <div><label>نوع الخدمة</label><select id="e-svc">${opt(ENDO_SERVICES, j?.service_type)}</select></div></div>
    <div class="row"><div><label>الموديل</label><input id="e-model" value="${esc(j?.model || '')}"></div>
      <div><label>الرقم التسلسلي</label><input id="e-sn" value="${esc(j?.serial_no || '')}"></div></div>
    <label>الحالة</label><select id="e-status">${opt(ENDO_STATUS, j?.status)}</select>
    <div class="row"><div><label>تاريخ الاستلام</label><input type="date" id="e-rec" value="${j?.received_date || today()}"></div>
      <div><label>موعد التسليم المتوقع</label><input type="date" id="e-exp" value="${j?.expected_date || ''}"></div>
      <div><label>تاريخ التسليم الفعلي</label><input type="date" id="e-del" value="${j?.delivered_date || ''}"></div></div>
    <label>ملاحظات</label><textarea id="e-note" rows="2">${esc(j?.note || '')}</textarea>
    <div class="modal-actions"><button class="btn btn-primary" id="e-save">حفظ</button>
      ${j ? '<button class="btn btn-danger" id="e-delete">حذف</button>' : ''}<button class="btn btn-ghost" id="e-cancel">إلغاء</button></div>`, () => {
    $('#e-cancel').onclick = closeModal;
    $('#e-save').onclick = async () => {
      const cid = $('#e-client').value; if (!cid) return toast('اختر المستشفى', true);
      const st = $('#e-status').value, dl = $('#e-del').value || (st === 'تم التسليم' ? today() : null);
      const row = { client_id: +cid, device_type: $('#e-dev').value, service_type: $('#e-svc').value, model: $('#e-model').value.trim(), serial_no: $('#e-sn').value.trim(),
        status: st, received_date: $('#e-rec').value || today(), expected_date: $('#e-exp').value || null, delivered_date: dl, note: $('#e-note').value.trim(), updated_at: new Date().toISOString() };
      const { error } = j ? await sb.from('endoscope_jobs').update(row).eq('id', j.id) : await sb.from('endoscope_jobs').insert(row);
      if (error) return toast('تعذر الحفظ: ' + error.message, true);
      closeModal(); toast('تم الحفظ ✓'); renderEndo();
    };
    if (j) $('#e-delete').onclick = () => confirmBox('حذف الجهاز', 'سيتم حذف هذا السجل نهائيًا.', async () => {
      const { error } = await sb.from('endoscope_jobs').delete().eq('id', j.id);
      if (error) return toast('تعذر الحذف: ' + error.message, true); toast('تم الحذف'); renderEndo(); });
  });
}

/* ---------- انضمام أعضاء جدد + الملف الشخصي ---------- */
const ROLE_LABEL = { owner: 'المالك', manager: 'مدير' };
const avatarHtml = (p, cls) => p && p.avatar_url
  ? `<img class="av-img ${cls || ''}" src="${esc(p.avatar_url)}" alt="">`
  : `<span class="av-img av-ph ${cls || ''}">${esc(initial(p && p.display_name))}</span>`;
(function injectJoinStyles() {
  const s = document.createElement('style');
  s.textContent = `.topbar{display:flex;justify-content:flex-start;margin-bottom:1rem}
.tb-user{display:flex;align-items:center;gap:.65rem;background:#fff;border:1px solid var(--line);border-radius:99px;padding:.3rem .9rem .3rem .4rem;cursor:pointer;box-shadow:var(--shadow);font-family:inherit}
.tb-user span:last-child{display:flex;flex-direction:column;text-align:right;line-height:1.25}
.tb-user b{font-size:.95rem;color:var(--ink)}.tb-user small{font-size:.75rem;color:var(--muted)}
.av-img{width:40px;height:40px;border-radius:50%;object-fit:cover;display:inline-flex;align-items:center;justify-content:center;flex:none;background:var(--primary-light);color:var(--primary);font-weight:800}
.av-img.lg{width:96px;height:96px;font-size:2rem}.av-img.md{width:56px;height:56px}
.link-btn{background:none;border:0;color:var(--accent);font-weight:700;cursor:pointer;margin-top:1rem;font-family:inherit;font-size:.9rem}
#su-form{text-align:right;margin-top:.6rem}#su-form label{display:block;margin:.55rem 0 .2rem;font-size:.85rem;font-weight:700}
#su-form .su-photo{display:flex;align-items:center;gap:.8rem}#su-form .su-note{font-size:.8rem;color:var(--muted);margin-top:.5rem}
.join-card{display:flex;gap:1rem;align-items:flex-start;background:#fff;border-radius:var(--radius);box-shadow:var(--shadow);padding:1rem 1.2rem;margin-bottom:.9rem}
.join-card .jc-main{flex:1;min-width:0}.join-card .jc-main small{display:block;color:var(--muted);margin-top:.15rem;word-break:break-word}
.join-card .jc-actions{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.7rem}
.join-count{background:var(--danger);color:#fff;border-radius:99px;font-style:normal;font-size:.72rem;padding:.05rem .45rem;margin-right:.4rem}
.join-count.hidden{display:none}
#pending-screen{position:fixed;inset:0;z-index:50}#pending-screen .login-card{margin:auto}`;
  document.head.appendChild(s);
})();
function resizeToJpeg(file, size) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = size;
      const m = Math.min(img.width, img.height), sx = (img.width - m) / 2, sy = (img.height - m) / 4;
      c.getContext('2d').drawImage(img, sx, Math.max(0, sy), m, m, 0, 0, size, size);
      URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('bad image')); };
    img.src = url;
  });
}
function showPending(prof) {
  $('#login-screen').classList.add('hidden'); $('#app').classList.add('hidden');
  let el = $('#pending-screen');
  if (!el) { el = document.createElement('div'); el.id = 'pending-screen'; el.className = 'login-wrap'; document.body.appendChild(el); }
  const rej = prof.role === 'rejected';
  el.innerHTML = `<div class="login-card">${avatarHtml(prof, 'lg')}<h1 style="margin-top:.8rem">${esc(prof.display_name)}</h1>
    <p class="login-sub">${rej ? 'تم رفض طلب الانضمام.' : 'تم استلام طلبك. بانتظار موافقة محمد حسن قبل الدخول.'}</p>
    ${rej ? '' : '<button id="pd-refresh" class="btn btn-primary btn-block">تحديث الحالة</button>'}
    <button id="pd-logout" class="btn btn-ghost btn-block">تسجيل خروج</button></div>`;
  $('#pd-logout').onclick = async () => { await sb.auth.signOut(); state.session = null; state.profile = null; showLogin(); };
  if (!rej) $('#pd-refresh').onclick = async () => {
    const { data: p } = await sb.from('profiles').select('*').eq('id', state.session.user.id).maybeSingle();
    if (p && (p.role === 'owner' || p.role === 'manager')) { state.profile = null; await onSignedIn(state.session); }
    else toast('الطلب لسه قيد المراجعة');
  };
}
function renderTopbar() {
  const p = state.profile; let t = $('#topbar');
  if (!t) { t = document.createElement('div'); t.id = 'topbar'; t.className = 'topbar'; document.querySelector('.main').prepend(t); }
  t.innerHTML = `<button class="tb-user" id="tb-user">${avatarHtml(p)}<span><b>${esc(p.display_name)}</b><small>${ROLE_LABEL[p.role] || ''}</small></span></button>`;
  $('#tb-user').onclick = openProfile;
}
function openProfile() {
  const p = state.profile; let newAvatar = null;
  openModal('ملفي الشخصي', `<div style="text-align:center"><div id="pf-av">${avatarHtml(p, 'lg')}</div>
    <label class="btn btn-ghost btn-sm" style="margin:.6rem 0;display:inline-block;cursor:pointer">تغيير الصورة<input type="file" id="pf-file" accept="image/*" style="display:none"></label></div>
    <label>الاسم</label><input id="pf-name" value="${esc(p.display_name)}">
    <label>الجوال</label><input id="pf-phone" dir="ltr" value="${esc(p.phone || '')}">
    <label>الوظيفة / الجهة</label><input id="pf-job" value="${esc(p.job_title || '')}">
    <div class="modal-actions" style="margin-top:1rem"><button class="btn btn-primary" id="pf-save">حفظ</button></div>`, () => {
    $('#pf-file').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { newAvatar = await resizeToJpeg(f, 192); $('#pf-av').innerHTML = avatarHtml({ avatar_url: newAvatar }, 'lg'); } catch (_) { toast('تعذر قراءة الصورة', true); }
    };
    $('#pf-save').onclick = async () => {
      const row = { display_name: $('#pf-name').value.trim() || p.display_name, phone: $('#pf-phone').value.trim(), job_title: $('#pf-job').value.trim() };
      if (newAvatar) row.avatar_url = newAvatar;
      const { error } = await sb.from('profiles').update(row).eq('id', p.id);
      if (error) return toast('تعذر الحفظ: ' + error.message, true);
      Object.assign(state.profile, row); renderTopbar();
      $('#user-chip').innerHTML = `${esc(state.profile.display_name)}<small>${ROLE_LABEL[state.profile.role] || ''}</small>`;
      closeModal(); toast('تم الحفظ');
    };
  });
}
async function refreshJoinCount() {
  const { count } = await sb.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'pending');
  const b = $('#join-count'); if (b) { b.textContent = count || ''; b.classList.toggle('hidden', !count); }
}
function setupJoinNav() {
  if (!isOwner() || $('#nav-join')) return;
  const b = document.createElement('button'); b.className = 'nav-btn nav-secondary'; b.id = 'nav-join';
  b.innerHTML = '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m4-13v6m-3-3h6"/></svg><span>طلبات الانضمام</span><em id="join-count" class="join-count hidden"></em>';
  b.onclick = e => { e.stopPropagation(); renderJoin(); };
  document.querySelector('.nav').insertBefore(b, $('#logout-btn2'));
  refreshJoinCount();
}
async function renderJoin() {
  document.querySelectorAll('.nav-btn').forEach(x => x.classList.remove('active')); $('#nav-join').classList.add('active');
  document.querySelector('.nav')?.classList.remove('open');
  const v = $('#view'); v.innerHTML = '<div class="empty">...جاري التحميل</div>';
  const { data: list, error } = await sb.from('profiles').select('*').neq('role', 'owner').order('created_at', { ascending: false });
  if (error) { v.innerHTML = '<div class="empty">تعذر التحميل</div>'; return; }
  const card = (p, actions) => `<div class="join-card">${avatarHtml(p, 'md')}<div class="jc-main"><b>${esc(p.display_name)}</b>
    <small>${esc(p.job_title || '')}${p.phone ? ' · <span dir="ltr">' + esc(p.phone) + '</span>' : ''}</small>${p.note ? `<small>${esc(p.note)}</small>` : ''}
    <div class="jc-actions">${actions}</div></div></div>`;
  const pend = list.filter(p => p.role === 'pending'), mem = list.filter(p => p.role === 'manager'), rej = list.filter(p => p.role === 'rejected');
  v.innerHTML = `<div class="page-head"><div><h2>طلبات الانضمام</h2><div class="sub">اقبل أو ارفض كل طلب. المقبول يدخل بصلاحية مدير: عرض وإضافة ملاحظات فقط.</div></div></div>
    <h3 style="margin:1rem 0 .6rem">بانتظار الموافقة (${pend.length})</h3>
    ${pend.map(p => card(p, `<button class="btn btn-primary btn-sm" data-act="approve" data-id="${p.id}">قبول</button><button class="btn btn-ghost btn-sm" data-act="reject" data-id="${p.id}">رفض</button>`)).join('') || '<div class="empty">لا توجد طلبات</div>'}
    <h3 style="margin:1.4rem 0 .6rem">الأعضاء الحاليون (${mem.length})</h3>
    ${mem.map(p => card(p, `<button class="btn btn-ghost btn-sm" data-act="reject" data-id="${p.id}">إلغاء الوصول</button>`)).join('') || '<div class="empty">لا يوجد</div>'}
    ${rej.length ? `<h3 style="margin:1.4rem 0 .6rem">مرفوضون (${rej.length})</h3>${rej.map(p => card(p, `<button class="btn btn-ghost btn-sm" data-act="approve" data-id="${p.id}">قبول</button>`)).join('')}` : ''}`;
  v.querySelectorAll('[data-act]').forEach(btn => btn.onclick = async () => {
    const role = btn.dataset.act === 'approve' ? 'manager' : 'rejected';
    const { error: e2 } = await sb.from('profiles').update({ role }).eq('id', btn.dataset.id);
    if (e2) return toast('تعذر التنفيذ: ' + e2.message, true);
    toast(role === 'manager' ? 'تم القبول' : 'تم'); renderJoin(); refreshJoinCount();
  });
}
(function initSignup() {
  const card = document.querySelector('.login-card'); if (!card) return;
  const box = document.createElement('div');
  box.innerHTML = `<button type="button" class="link-btn" id="su-toggle">ليس لديك حساب؟ طلب انضمام</button>
  <div id="su-form" class="hidden">
    <div class="su-photo"><span id="su-prev" class="av-img lg av-ph">📷</span><label class="btn btn-ghost btn-sm" style="cursor:pointer;margin:0">اختر صورتك<input type="file" id="su-file" accept="image/*" style="display:none"></label></div>
    <label>الاسم الكامل</label><input id="su-name" style="text-align:right">
    <label>الجوال</label><input id="su-phone" dir="ltr">
    <label>الوظيفة / الجهة</label><input id="su-job" style="text-align:right">
    <label>البريد الإلكتروني</label><input id="su-email" type="email" dir="ltr">
    <label>كلمة المرور (8 أحرف على الأقل)</label><input id="su-pass" type="password" dir="ltr">
    <label>ملاحظة (اختياري)</label><input id="su-note" style="text-align:right">
    <button type="button" id="su-send" class="btn btn-primary btn-block">إرسال طلب الانضمام</button>
    <div id="su-msg" class="su-note"></div></div>`;
  card.appendChild(box);
  let avatar = null;
  $('#su-toggle').onclick = () => $('#su-form').classList.toggle('hidden');
  $('#su-file').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try { avatar = await resizeToJpeg(f, 192); $('#su-prev').outerHTML = `<img id="su-prev" class="av-img lg" src="${avatar}" alt="">`; } catch (_) { $('#su-msg').textContent = 'تعذر قراءة الصورة'; }
  };
  $('#su-send').onclick = async () => {
    const m = $('#su-msg'), name = $('#su-name').value.trim(), email = $('#su-email').value.trim(), pass = $('#su-pass').value;
    if (!avatar) { m.textContent = 'الصورة مطلوبة'; return; }
    if (!name || !email) { m.textContent = 'الاسم والبريد مطلوبان'; return; }
    if (pass.length < 8) { m.textContent = 'كلمة المرور 8 أحرف على الأقل'; return; }
    $('#su-send').disabled = true; m.textContent = '...جاري الإرسال';
    const { data, error } = await sb.auth.signUp({ email, password: pass, options: { data: { full_name: name, phone: $('#su-phone').value.trim(), job_title: $('#su-job').value.trim(), note: $('#su-note').value.trim(), avatar } } });
    $('#su-send').disabled = false;
    if (error) { m.textContent = 'تعذر الإرسال: ' + error.message; return; }
    if (!data.session) m.textContent = 'تم إرسال الطلب. أكّد بريدك من الرسالة التي وصلتك، ثم انتظر موافقة محمد حسن.';
  };
})();
