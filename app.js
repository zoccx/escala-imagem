/* ==========================================================================
   PlantãoImagem — Controlador Client-Side v2.3 (Completo)
   - Delegação global de [data-close-modal] (Fechar/Cancelar em todos os modais)
   - Sidebar recolhível no Desktop (X e ☰) + Drawer no Mobile
   - Modal "Ofertar Meu Plantão" encadeado: Mês -> Dia -> Período
   - Modal Exportar / Imprimir por Mês + Folha A4 Paisagem em 1 Página
   - Limpeza de Auditoria (toda a lista ou > 30 dias)
   - Exclusão definitiva de cadastro de médico em "Gerenciar Médico"
   - Controle de visibilidade para plantonistas via Configurações & QR
   ========================================================================== */
(function () {
  'use strict';

  const VALID_UFS = [
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
    'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
    'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
  ];

  const FIXED_SLOTS = {
    '07:00': { slot: '07:00', inicio: '07:00', fim: '13:00', label: '07:00 às 13:00 (Manhã · 6h)', short: '07:00–13:00' },
    '13:00': { slot: '13:00', inicio: '13:00', fim: '19:00', label: '13:00 às 19:00 (Tarde · 6h)', short: '13:00–19:00' },
    '19:00': { slot: '19:00', inicio: '19:00', fim: '07:00', label: '19:00 às 07:00 (Noturno · 12h)', short: '19:00–07:00' }
  };

  const SLOT_ORDER = ['07:00', '13:00', '19:00'];

  const DOW_NAMES = [
    'Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira',
    'Quinta-feira', 'Sexta-feira', 'Sábado'
  ];

  const DOW_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

  const STORAGE_KEYS = {
    TOKEN: 'pi_session_token',
    THEME: 'pi_theme_mode',
    UF: 'pi_last_uf',
    SIDEBAR_COLLAPSED: 'pi_sidebar_collapsed'
  };

  const VIEW_META = {
    overview:         { title: 'Visão Geral',          subtitle: 'Cobertura em tempo real e ofertas do setor' },
    schedule:         { title: 'Escala Mensal',        subtitle: '07:00 (6h) · 13:00 (6h) · 19:00 (12h noturno)' },
    offers:           { title: 'Ofertas & Aceites',    subtitle: 'Plantões ofertados e assumidos no setor' },
    'fixed-schedule': { title: 'Escala Fixa',          subtitle: 'Plantonistas fixos recorrentes para os próximos meses' },
    logs:             { title: 'Registro / LGPD',      subtitle: 'Controle administrativo de plantões (Coordenação)' },
    notices:          { title: 'Mural de Avisos',      subtitle: 'Comunicados oficiais com ciência individual' },
    team:             { title: 'Equipe Médica',        subtitle: 'Corpo clínico ativo e nome exibido na escala' },
    users:            { title: 'Usuários & CRMs',      subtitle: 'Aprovação, setores, perfis, exclusão e senhas' },
    sectors:          { title: 'Gerenciar Setores',    subtitle: 'Áreas, cores, ícones e turnos padrão' },
    settings:         { title: 'Configurações & QR',   subtitle: 'Parâmetros globais, e-mails e compartilhamento' },
    audit:            { title: 'Trilha de Auditoria',     subtitle: 'Histórico administrativo e rastreabilidade' },
    'my-finance':     { title: 'Meus Valores & Controle', subtitle: 'Demonstrativo individual, status NF e controle pessoal' },
    'finance-admin':  { title: 'Valores & Fechamento',    subtitle: 'Tabela de valores por setor, conferência e liberação de NF' }
  };

  const SHIFT_STATUS_META = {
    SCHEDULED: { label: 'Escalado',    cls: 'badge-green' },
    OFFERED:   { label: 'Ofertado',    cls: 'badge-amber' },
    OPEN:      { label: 'Vaga aberta', cls: 'badge-slate' },
    CANCELLED: { label: 'Cancelado',   cls: 'badge-red' }
  };

  const USER_STATUS_META = {
    ACTIVE:  { label: 'Ativo',     cls: 'badge-green' },
    PENDING: { label: 'Pendente',  cls: 'badge-amber' },
    BLOCKED: { label: 'Bloqueado', cls: 'badge-red' }
  };

  const NOTICE_PRIO_META = {
    NORMAL:    { label: 'Normal',     cls: 'badge-blue',  cardCls: '' },
    IMPORTANT: { label: 'Importante', cls: 'badge-amber', cardCls: 'notice-important' },
    URGENT:    { label: 'Urgente',    cls: 'badge-red',   cardCls: 'notice-urgent' }
  };

  const state = {
    token: readStore(STORAGE_KEYS.TOKEN, ''),
    setup: null,
    user: null,
    config: {},
    sectors: [],
    peers: [],
    fixedRules: [],
    shifts: [],
    offers: [],
    logs: [],
    notices: [],
    readNoticeIds: [],
    users: [],
    noticeAckCounts: {},
    audit: [],
    serverToday: '',
    monthKey: currentMonthKeyLocal(),
    activeView: 'overview',
    previewSectorId: null,

    // Filtros
    scheduleSectorFilter: '',
    calMode: 'calendar',
    shiftSearch: '',
    shiftStatus: 'ALL',
    shiftMineOnly: false,
    offersSectorFilter: 'ALL',
    offersTab: 'AVAILABLE',
    fixedSectorFilter: 'ALL',
    fixedDayFilter: 'ALL',
    fixedSlotFilter: 'ALL',
    noticeFilter: 'ACTIVE',
    teamSectorFilter: 'ALL',
    teamSearch: '',
    userFilter: 'ALL',
    userSearch: '',
    auditSearch: '',

    // Estado do modal "Ofertar Meu Plantão" (Mês -> Dia -> Período)
    quickOfferShifts: [],

    // Controle interno
    fxOccMode: 'ALL',
    charts: { dist: null, equity: null },
    clockTimer: null,
    confirmCallback: null,
    cmdkItems: [],
    cmdkIndex: 0
  };

  let activeSyncCount = 0;

  /* ========================================================================
     1. Utilitários Gerais & Storage Seguro
     ======================================================================== */

  function $(id) { return document.getElementById(id); }

  function readStore(key, fallback) {
    try {
      const val = window.localStorage.getItem(key);
      return val === null ? fallback : val;
    } catch (_) {
      return fallback;
    }
  }

  function writeStore(key, val) {
    try {
      if (val === '' || val === null || val === undefined) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, String(val));
      }
    } catch (_) {}
  }

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isTrue(val) {
    if (val === true) return true;
    return String(val || '').trim().toUpperCase() === 'TRUE';
  }

  function safeHex(hex, fallback) {
    const s = String(hex || '').trim();
    return /^#[0-9A-Fa-f]{6}$/.test(s) ? s : (fallback || '#2563EB');
  }

  function isDesktop() {
    return window.innerWidth > 960;
  }

  function isRealCoord() {
    return Boolean(state.user && state.user.perfil === 'COORDINATOR');
  }

  function isEffectiveCoord() {
    return isRealCoord() && !state.previewSectorId;
  }

  function effectiveSectorId() {
    if (state.previewSectorId) return state.previewSectorId;
    return state.user ? state.user.setor_id : '';
  }

  function currentMonthKeyLocal() {
    const d = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit'
    }).formatToParts(d);
    const y = (parts.find(p => p.type === 'year') || {}).value || d.getFullYear();
    const m = (parts.find(p => p.type === 'month') || {}).value || String(d.getMonth() + 1).padStart(2, '0');
    return y + '-' + m;
  }

  function nowPartsSP() {
    const d = new Date();
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(d);
    const get = (t) => (parts.find(p => p.type === t) || {}).value || '00';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return {
      date: get('year') + '-' + get('month') + '-' + get('day'),
      time: hour + ':' + get('minute')
    };
  }

  function todayIso() {
    return state.serverToday || nowPartsSP().date;
  }

  function shiftMonth(monthKey, delta) {
    const [y, m] = String(monthKey).split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
  }

  function addDays(dateStr, delta) {
    const [y, m, d] = String(dateStr).split('-').map(Number);
    const dt = new Date(y, m - 1, d + delta, 12, 0, 0);
    return dt.getFullYear() + '-' +
      String(dt.getMonth() + 1).padStart(2, '0') + '-' +
      String(dt.getDate()).padStart(2, '0');
  }

  function fmtMonthLabel(monthKey) {
    const [y, m] = String(monthKey).split('-').map(Number);
    const raw = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 15));
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  function fmtDateBR(dateStr) {
    const s = String(dateStr || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '—';
    const [y, m, d] = s.split('-');
    return d + '/' + m + '/' + y;
  }

  function fmtDateWithDowBR(dateStr) {
    const s = String(dateStr || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '—';
    const [y, m, d] = s.split('-').map(Number);
    const dow = new Date(y, m - 1, d, 12, 0, 0).getDay();
    return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + ' (' + DOW_SHORT[dow] + ')';
  }

  function fmtDateShortBR(dateStr) {
    const s = String(dateStr || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '—';
    const [, m, d] = s.split('-');
    return d + '/' + m;
  }

  function fmtDateTimeBR(isoStr) {
    const s = String(isoStr || '').trim();
    if (!s) return '—';
    const dt = new Date(s);
    if (isNaN(dt.getTime())) return s;
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(dt).replace(',', '');
  }

  function fmtCrm(crmKeyOrUf, num) {
    if (num !== undefined && num !== '') {
      return 'CRM-' + String(crmKeyOrUf || '').toUpperCase() + ' ' + String(num);
    }
    const raw = String(crmKeyOrUf || '').trim().toUpperCase();
    if (!raw) return '—';
    const idx = raw.indexOf('_');
    return idx === -1 ? 'CRM ' + raw : 'CRM-' + raw.slice(0, idx) + ' ' + raw.slice(idx + 1);
  }

  function initials(name) {
    const cleaned = String(name || '').replace(/^(dr\(a\)\.?|dr\.?|dra\.?)\s+/i, '').trim();
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (!parts.length) return '--';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function fallbackDisplayName(fullName) {
    const cleaned = String(fullName || '').replace(/^(dr\(a\)\.?|dr\.?|dra\.?)\s+/i, '').trim();
    const first = cleaned.split(/\s+/)[0] || '';
    return first ? first.toLocaleUpperCase('pt-BR') : '—';
  }

  function shiftDisplayName(shift) {
    if (!shift || !shift.crm_key) return '—';
    return shift.display_name || fallbackDisplayName(shift.medico_nome);
  }

  function slotLabel(slotKey) {
    const info = FIXED_SLOTS[slotKey];
    return info ? info.label : String(slotKey || '');
  }

  function slotShort(slotKey) {
    const info = FIXED_SLOTS[slotKey];
    return info ? info.short : String(slotKey || '');
  }

  function getSector(id) {
    return state.sectors.find(s => s.id === id) || null;
  }

  function visibleSectors() {
    if (isEffectiveCoord()) return state.sectors.slice();
    const sid = effectiveSectorId();
    return state.sectors.filter(s => s.id === sid);
  }

  function activeVisibleSectors() {
    return visibleSectors().filter(s => isTrue(s.ativo));
  }

  function timeToMin(t) {
    const m = String(t || '').match(/^(\d{2}):(\d{2})$/);
    if (!m) return -1;
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function isShiftLiveNow(shift, nowDate, nowMin) {
    if (shift.status !== 'SCHEDULED' && shift.status !== 'OFFERED') return false;
    if (!shift.crm_key) return false;
    const ini = timeToMin(shift.inicio);
    const fim = timeToMin(shift.fim);
    if (ini < 0 || fim < 0) return false;
    if (ini < fim) {
      return shift.data === nowDate && nowMin >= ini && nowMin < fim;
    }
    if (shift.data === nowDate && nowMin >= ini) return true;
    return shift.data === addDays(nowDate, -1) && nowMin < fim;
  }

  function fmtRuleRecurrenceText(dowNum, occStr, slotKey) {
    const dow = Number(dowNum);
    const isMasc = dow === 0 || dow === 6;
    const dayName = (DOW_NAMES[dow] || '').toLowerCase();
    const occ = String(occStr || 'ALL').trim().toUpperCase();
    let prefix = '';
    if (!occ || occ === 'ALL') {
      prefix = (isMasc ? 'Todo ' : 'Toda ') + dayName;
    } else {
      const nums = occ.split(',').filter(Boolean);
      const ord = nums.map(n => n + (isMasc ? 'º' : 'ª')).join(', ');
      const suffix = nums.indexOf('5') !== -1 ? ' (quando houver)' : '';
      prefix = (isMasc ? 'Todo ' : 'Toda ') + ord + ' ' + dayName + suffix;
    }
    return prefix + ' · ' + slotLabel(slotKey);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch (_) {}
    }
  }

  function cssVar(name, fallback) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  }

  function downloadBlob(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 150);
  }

  function emptyHtml(icon, title, desc) {
    return '<div class="empty-state">' +
      '<div class="empty-icon"><i data-lucide="' + icon + '"></i></div>' +
      '<div class="empty-title">' + esc(title) + '</div>' +
      '<div class="empty-desc">' + esc(desc) + '</div>' +
    '</div>';
  }

  function buildMonthOptions(startOffset, endOffset, selectedMonth) {
    const base = currentMonthKeyLocal();
    const list = [];
    for (let i = startOffset; i <= endOffset; i++) {
      list.push(shiftMonth(base, i));
    }
    if (selectedMonth && list.indexOf(selectedMonth) === -1) {
      list.push(selectedMonth);
      list.sort();
    }
    return list;
  }

  /* ========================================================================
     2. Feedback Visual: Sync, Toasts, Botões & Tema
     ======================================================================== */

  function setSyncing(on, label) {
    activeSyncCount = Math.max(0, activeSyncCount + (on ? 1 : -1));
    const pill = $('syncPill');
    if (activeSyncCount > 0) {
      $('syncPillText').textContent = label || 'Sincronizando...';
      pill.classList.remove('hidden');
    } else {
      pill.classList.add('hidden');
    }
  }

  function showToast(message, type) {
    const stack = $('toastStack');
    if (!stack) return;
    const el = document.createElement('div');
    el.className = 'toast toast-' + (type || 'info');
    el.innerHTML =
      '<div style="flex:1;min-width:0;">' + esc(message) + '</div>' +
      '<button type="button" class="toast-close" aria-label="Fechar">&times;</button>';
    el.querySelector('.toast-close').addEventListener('click', () => el.remove());
    stack.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.remove(); }, 4800);
  }

  function setBtnBusy(btn, busy, busyText) {
    if (!btn) return;
    if (busy) {
      if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner spinner-sm"></span><span>' + esc(busyText || 'Processando...') + '</span>';
    } else {
      btn.disabled = false;
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
        refreshIcons();
      }
    }
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
    writeStore(STORAGE_KEYS.THEME, t);
    document.querySelectorAll('[data-theme-icon]').forEach(el => {
      el.setAttribute('data-lucide', t === 'dark' ? 'sun' : 'moon');
    });
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', t === 'dark' ? '#070C17' : '#0F172A');
    refreshIcons();
    if (state.user && state.activeView === 'overview') renderOverviewCharts();
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  }

  /* ========================================================================
     3. Ponte de Comunicação com Apps Script
     ======================================================================== */

  async function callServer(fnName, ...args) {
    const apiUrl = (window.PLANTAO_API_URL || '').trim();
    if (!apiUrl || apiUrl.indexOf('COLE_SEU_ID_AQUI') !== -1) {
      throw new Error('Configure a URL da API (/exec) no arquivo config.js.');
    }

    let response;
    try {
      response = await fetch(apiUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: fnName, args: args })
      });
    } catch (_) {
      throw new Error('Falha de conexão com o servidor. Verifique sua internet.');
    }

    if (!response.ok) {
      throw new Error('Erro HTTP ' + response.status + ' ao comunicar com o servidor.');
    }

    let res;
    try {
      res = await response.json();
    } catch (_) {
      throw new Error('Resposta inválida do servidor. Verifique se a implantação /exec está publicada como "Qualquer pessoa".');
    }

    if (res && res.ok === false) {
      const err = new Error(res.error || 'Erro ao processar solicitação.');
      err.code = res.code || 'ERROR';
      throw err;
    }
    return res;
  }

  function handleServerError(err, silent) {
    if (err && err.code === 'AUTH_REQUIRED') {
      forceSignOut(err.message || 'Sua sessão expirou. Entre novamente.');
      return;
    }
    if (!silent) showToast((err && err.message) || 'Ocorreu um erro inesperado.', 'error');
  }

  /* ========================================================================
     4. Inicialização & Autenticação (CRM + UF)
     ======================================================================== */

  function populateUfSelects() {
    const lastUf = readStore(STORAGE_KEYS.UF, 'SP');
    const html = VALID_UFS.map(uf =>
      '<option value="' + uf + '"' + (uf === lastUf ? ' selected' : '') + '>' + uf + '</option>'
    ).join('');
    if ($('loginUf')) $('loginUf').innerHTML = html;
    if ($('regUf')) $('regUf').innerHTML = html;
  }

  function showAuthFeedback(msg, kind) {
    const box = $('authFeedback');
    box.className = 'auth-feedback ' + (kind === 'success' ? 'success' : 'error');
    box.textContent = msg;
    box.classList.remove('hidden');
  }

  function clearAuthFeedback() {
    $('authFeedback').classList.add('hidden');
    $('authFeedback').textContent = '';
  }

  function switchAuthTab(tab) {
    clearAuthFeedback();
    document.querySelectorAll('[data-auth-tab]').forEach(btn => {
      const active = btn.dataset.authTab === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $('loginForm').classList.toggle('hidden', tab !== 'login');
    $('registerForm').classList.toggle('hidden', tab !== 'register');
  }

  function applyPublicBranding(info) {
    const appName = (info && info.appName) || 'PlantãoImagem';
    const hosp = (info && info.hospitalName) || 'Diagnóstico por Imagem';
    document.title = appName + ' — ' + hosp;
    ['mobileAuthAppName', 'sideAppName'].forEach(id => { if ($(id)) $(id).textContent = appName; });
    ['mobileAuthHospitalName', 'sideHospitalName'].forEach(id => { if ($(id)) $(id).textContent = hosp; });

    const sectors = (info && info.sectors) || [];
    const sel = $('regSector');
    if (sel) {
      sel.innerHTML = sectors.length
        ? '<option value="">Selecione seu setor...</option>' +
          sectors.map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + (s.especialidade ? ' (' + esc(s.especialidade) + ')' : '') + '</option>').join('')
        : '<option value="">Nenhum setor ativo disponível</option>';
    }

    const firstAccess = info && !info.hasCoordinator;
    $('setupBanner').classList.toggle('hidden', !firstAccess);
    if (firstAccess) {
      $('regSubmitLabel').textContent = 'Criar conta de Coordenador';
      $('regApprovalHint').textContent = 'Esta conta inicial terá perfil de Coordenador Médico com acesso total e imediato.';
    } else if (info && info.exigirAprovacaoCadastro) {
      $('regSubmitLabel').textContent = 'Enviar cadastro';
      $('regApprovalHint').textContent = 'Após o envio, seu acesso será liberado assim que o Coordenador aprovar seu CRM.';
    } else {
      $('regSubmitLabel').textContent = 'Criar cadastro';
      $('regApprovalHint').textContent = 'Cadastro liberado automaticamente após validação de CRM único.';
    }
  }

  async function initApp() {
    applyTheme(readStore(STORAGE_KEYS.THEME, 'light'));
    if (readStore(STORAGE_KEYS.SIDEBAR_COLLAPSED, '0') === '1') {
      $('appShell').classList.add('sidebar-collapsed');
    }
    populateUfSelects();
    bindEvents();
    refreshIcons();

    try {
      const setup = await callServer('apiCheckSetupStatus');
      state.setup = setup;
      applyPublicBranding(setup);

      if (state.token) {
        $('bootLoaderText').textContent = 'Validando sessão...';
        try {
          await loadBootstrap(state.monthKey, true);
          enterAppShell();
          return;
        } catch (_) {
          writeStore(STORAGE_KEYS.TOKEN, '');
          state.token = '';
        }
      }
      showAuthScreen(!setup.hasCoordinator ? 'register' : 'login');
    } catch (err) {
      showAuthScreen('login');
      showAuthFeedback('Não foi possível conectar ao servidor: ' + (err.message || err), 'error');
    } finally {
      $('bootLoader').classList.add('hidden');
      refreshIcons();
    }
  }

  function showAuthScreen(tab) {
    stopClock();
    $('appShell').classList.add('hidden');
    $('authScreen').classList.remove('hidden');
    switchAuthTab(tab || 'login');
    refreshIcons();
  }

  function forceSignOut(message) {
    writeStore(STORAGE_KEYS.TOKEN, '');
    state.token = '';
    state.user = null;
    state.previewSectorId = null;
    closeAllModals();
    closeCmdk();
    showAuthScreen('login');
    if (message) showAuthFeedback(message, 'error');
  }

  function ensureDefaultScheduleSector() {
    const activeSecs = activeVisibleSectors();
    if (!isEffectiveCoord()) {
      state.scheduleSectorFilter = effectiveSectorId();
      state.offersSectorFilter = effectiveSectorId();
      state.teamSectorFilter = effectiveSectorId();
      return;
    }
    if (!state.scheduleSectorFilter || (state.scheduleSectorFilter !== 'ALL' && !getSector(state.scheduleSectorFilter))) {
      state.scheduleSectorFilter = activeSecs.length ? activeSecs[0].id : 'ALL';
    }
  }

  function enterAppShell() {
    $('authScreen').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    ensureDefaultScheduleSector();
    syncChrome();
    switchView(state.activeView || 'overview');
    startClock();
  }

  async function loadBootstrap(monthKey, silent) {
    if (!silent) setSyncing(true, 'Atualizando escala...');
    try {
      const data = await callServer('apiGetBootstrap', state.token, monthKey || state.monthKey);
      state.serverToday = data.serverToday;
      state.monthKey = data.monthKey;
      state.user = data.user;
      state.config = data.config || {};
      state.sectors = Array.isArray(data.sectors) ? data.sectors : [];
      state.peers = Array.isArray(data.peers) ? data.peers : [];
      state.fixedRules = Array.isArray(data.fixedRules) ? data.fixedRules : [];
      state.shifts = Array.isArray(data.shifts) ? data.shifts : [];
      state.offers = Array.isArray(data.offers) ? data.offers : [];
      state.logs = Array.isArray(data.logs) ? data.logs : [];
      state.notices = Array.isArray(data.notices) ? data.notices : [];
      state.readNoticeIds = Array.isArray(data.readNoticeIds) ? data.readNoticeIds : [];
      state.users = Array.isArray(data.users) ? data.users : [];
      state.noticeAckCounts = data.noticeAckCounts || {};
      state.audit = Array.isArray(data.audit) ? data.audit : [];

      if (state.previewSectorId && !getSector(state.previewSectorId)) {
        state.previewSectorId = null;
      }
      ensureDefaultScheduleSector();

      if (!silent) {
        syncChrome();
        renderActiveView();
      }
      return data;
    } finally {
      if (!silent) setSyncing(false);
    }
  }

  async function handleLoginSubmit(ev) {
    ev.preventDefault();
    clearAuthFeedback();
    const uf = $('loginUf').value;
    const crm = $('loginCrm').value.trim();
    const senha = $('loginPassword').value;
    if (!crm || !senha) {
      showAuthFeedback('Informe UF, número do CRM e senha.', 'error');
      return;
    }
    const btn = $('loginSubmitBtn');
    setBtnBusy(btn, true, 'Entrando...');
    try {
      const res = await callServer('apiLogin', { uf, crm_numero: crm, senha });
      writeStore(STORAGE_KEYS.UF, uf);
      writeStore(STORAGE_KEYS.TOKEN, res.token);
      state.token = res.token;
      state.user = res.user;
      state.previewSectorId = null;
      state.activeView = res.user.perfil === 'COORDINATOR' ? 'overview' : 'schedule';
      $('loginPassword').value = '';
      await loadBootstrap(state.monthKey, true);
      enterAppShell();
      showToast('Bem-vindo(a), ' + (state.user.display_name || res.user.nome_completo) + '!', 'success');
    } catch (err) {
      showAuthFeedback(err.message || 'Falha ao entrar.', 'error');
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleRegisterSubmit(ev) {
    ev.preventDefault();
    clearAuthFeedback();
    const nome = $('regName').value.trim();
    const uf = $('regUf').value;
    const crm = $('regCrm').value.trim();
    const setorId = $('regSector').value;
    const email = $('regEmail').value.trim();
    const telefone = $('regPhone').value.trim();
    const senha = $('regPassword').value;
    const confirma = $('regPasswordConfirm').value;

    if (nome.length < 4) return showAuthFeedback('Informe o nome completo.', 'error');
    if (!crm) return showAuthFeedback('Informe o número do CRM.', 'error');
    if (!setorId) return showAuthFeedback('Selecione seu setor de atuação.', 'error');
    if (senha.length < 6) return showAuthFeedback('A senha deve ter no mínimo 6 caracteres.', 'error');
    if (senha !== confirma) return showAuthFeedback('As senhas digitadas não coincidem.', 'error');

    const btn = $('regSubmitBtn');
    setBtnBusy(btn, true, 'Enviando...');
    try {
      const res = await callServer('apiRegister', {
        uf, crm_numero: crm, nome_completo: nome, email, telefone, setor_id: setorId, senha
      });
      writeStore(STORAGE_KEYS.UF, uf);
      $('registerForm').reset();
      populateUfSelects();

      if (res.token) {
        writeStore(STORAGE_KEYS.TOKEN, res.token);
        state.token = res.token;
        state.user = res.user;
        state.previewSectorId = null;
        state.activeView = res.user.perfil === 'COORDINATOR' ? 'overview' : 'schedule';
        await loadBootstrap(state.monthKey, true);
        enterAppShell();
        showToast(res.message || 'Cadastro realizado com sucesso!', 'success');
      } else {
        switchAuthTab('login');
        $('loginUf').value = uf;
        $('loginCrm').value = crm.replace(/\D/g, '');
        showAuthFeedback(res.message || 'Cadastro enviado! Aguarde aprovação do Coordenador.', 'success');
      }
    } catch (err) {
      showAuthFeedback(err.message || 'Não foi possível concluir o cadastro.', 'error');
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleLogout() {
    const tok = state.token;
    writeStore(STORAGE_KEYS.TOKEN, '');
    state.token = '';
    state.user = null;
    state.previewSectorId = null;
    closeMobileDrawer();
    showAuthScreen('login');
    showToast('Você saiu da sua conta.', 'info');
    if (tok) { try { await callServer('apiLogout', tok); } catch (_) {} }
  }

  /* ========================================================================
     5. Escopo por Setor, Sidebar (Desktop + Mobile), Chrome & Banner de Ofertas
     ======================================================================== */

  function toggleSidebar() {
    if (isDesktop()) {
      const collapsed = $('appShell').classList.toggle('sidebar-collapsed');
      writeStore(STORAGE_KEYS.SIDEBAR_COLLAPSED, collapsed ? '1' : '0');
    } else {
      const isOpen = $('sidebar').classList.contains('open');
      if (isOpen) closeMobileDrawer();
      else openMobileDrawer();
    }
  }

  function handleSidebarCloseBtn() {
    if (isDesktop()) {
      $('appShell').classList.add('sidebar-collapsed');
      writeStore(STORAGE_KEYS.SIDEBAR_COLLAPSED, '1');
    } else {
      closeMobileDrawer();
    }
  }

  function openMobileDrawer() {
    $('sidebar').classList.add('open');
    $('sidebarOverlay').classList.add('open');
  }

  function closeMobileDrawer() {
    $('sidebar').classList.remove('open');
    $('sidebarOverlay').classList.remove('open');
  }

  function scopedShifts() {
    if (isEffectiveCoord()) return state.shifts;
    const sid = effectiveSectorId();
    return state.shifts.filter(s => s.setor_id === sid);
  }

  function scopedOffers() {
    if (isEffectiveCoord()) return state.offers;
    const sid = effectiveSectorId();
    return state.offers.filter(o => o.setor_id === sid);
  }

  function scopedNotices() {
    if (isEffectiveCoord()) return state.notices;
    const sid = effectiveSectorId();
    return state.notices.filter(n => isTrue(n.ativo) && (n.setor_id === 'ALL' || n.setor_id === sid));
  }

  function scopedPeers() {
    if (isEffectiveCoord()) return state.peers;
    const sid = effectiveSectorId();
    return state.peers.filter(p => p.setor_id === sid);
  }

  function syncChrome() {
    const cfg = state.config || {};
    const appName = cfg.app_name || 'PlantãoImagem';
    const hospName = cfg.hospital_nome || 'Diagnóstico por Imagem';
    document.title = appName + ' — ' + hospName;
    $('sideAppName').textContent = appName;
    $('sideHospitalName').textContent = hospName;
    $('monthLabel').textContent = fmtMonthLabel(state.monthKey);

    if (state.user) {
      $('sideUserAvatar').textContent = initials(state.user.nome_completo);
      $('sideUserName').textContent = state.user.nome_completo;
      $('sideUserCrm').textContent = fmtCrm(state.user.crm_key) + ' · ' + (state.user.display_name || '');
    }

    const coord = isEffectiveCoord();
    $('sidebarAdminGroup').classList.toggle('hidden', !coord);
    document.querySelectorAll('.coord-only').forEach(el => el.classList.toggle('hidden', !coord));
    document.querySelectorAll('.physician-only').forEach(el => el.classList.toggle('hidden', coord));

    const previewBanner = $('previewBanner');
    if (state.previewSectorId) {
      const pSec = getSector(state.previewSectorId);
      $('previewBannerText').textContent =
        'Pré-visualizando como plantonista do setor ' + (pSec ? pSec.nome : state.previewSectorId) + '.';
      previewBanner.classList.remove('hidden');
    } else {
      previewBanner.classList.add('hidden');
    }

    const accentSec = !coord ? getSector(effectiveSectorId()) : getSector(state.scheduleSectorFilter);
    document.documentElement.style.setProperty('--sector-accent', accentSec ? safeHex(accentSec.cor_hex) : '#2563EB');

    const visSecs = activeVisibleSectors();
    $('sidebarSectorsList').innerHTML = visSecs.map(s => {
      const activeCls = state.activeView === 'schedule' && state.scheduleSectorFilter === s.id ? ' active' : '';
      return '<button type="button" class="nav-item' + activeCls + '" data-nav-sector="' + esc(s.id) + '">' +
        '<span class="sector-dot" style="background:' + esc(safeHex(s.cor_hex)) + ';"></span>' +
        '<span class="nav-label">' + esc(s.nome_curto || s.nome) + '</span>' +
        '</button>';
    }).join('');

    updateNavBadges();
    renderGlobalOffersBanner();
    applyPhysicianVisibility();
    refreshIcons();
  }

  function applyPhysicianVisibility() {
    const coord = isEffectiveCoord();
    const cfg = state.config || {};

    const showDist   = coord || isTrue(cfg.phys_show_chart_dist);
    const showEquity = coord || isTrue(cfg.phys_show_chart_equity);
    const showComm   = coord || isTrue(cfg.phys_show_comm_team);

    if ($('chartDistCard'))      $('chartDistCard').classList.toggle('hidden', !showDist);
    if ($('chartEquityCard'))    $('chartEquityCard').classList.toggle('hidden', !showEquity);
    if ($('overviewChartsGrid')) $('overviewChartsGrid').classList.toggle('hidden', !showDist && !showEquity);

    if ($('sidebarCommGroup'))    $('sidebarCommGroup').classList.toggle('hidden', !showComm);
    if ($('mobileNavNoticesBtn')) $('mobileNavNoticesBtn').classList.toggle('hidden', !showComm);

    document.querySelectorAll('[data-goto-view="notices"]').forEach(el => {
      el.classList.toggle('hidden', !showComm);
    });
  }

  function updateNavBadges() {
    const offersCount = scopedOffers().length;
    setBadge('badgeOffers', offersCount);
    setBadge('mobileBadgeOffers', offersCount);

    const unreadNotices = scopedNotices().filter(n => isTrue(n.ativo) && state.readNoticeIds.indexOf(n.id) === -1).length;
    setBadge('badgeNotices', unreadNotices);
    setBadge('mobileBadgeNotices', unreadNotices);

    const pendingUsers = isEffectiveCoord() ? state.users.filter(u => u.status === 'PENDING').length : 0;
    setBadge('badgePendingUsers', pendingUsers);
  }

  function setBadge(id, count) {
    const el = $(id);
    if (!el) return;
    if (count > 0) {
      el.textContent = count > 99 ? '99+' : String(count);
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  function renderGlobalOffersBanner() {
    const banner = $('globalOffersBanner');
    if (!banner) return;
    const showOnView = state.activeView === 'overview' || state.activeView === 'schedule';
    if (!showOnView) {
      banner.classList.add('hidden');
      return;
    }

    let list = scopedOffers();
    if (isEffectiveCoord() && state.activeView === 'schedule' && state.scheduleSectorFilter && state.scheduleSectorFilter !== 'ALL') {
      list = list.filter(o => o.setor_id === state.scheduleSectorFilter);
    }

    if (!list.length) {
      banner.classList.add('hidden');
      return;
    }

    const fromOthers = list.filter(o => o.crm_key !== state.user.crm_key);
    const secName = !isEffectiveCoord()
      ? ((getSector(effectiveSectorId()) || {}).nome_curto || 'seu setor')
      : (state.scheduleSectorFilter !== 'ALL' && state.activeView === 'schedule'
          ? ((getSector(state.scheduleSectorFilter) || {}).nome_curto || state.scheduleSectorFilter)
          : 'serviço');

    $('globalOffersTitle').textContent =
      list.length === 1
        ? '1 plantão sendo ofertado em ' + secName
        : list.length + ' plantões sendo ofertados em ' + secName;

    $('globalOffersSub').textContent = fromOthers.length
      ? 'Clique em uma oferta abaixo para visualizar detalhes ou aceitar imediatamente.'
      : 'Você possui oferta(s) aguardando aceite de um colega do setor.';

    $('globalOffersChips').innerHTML = list.slice(0, 5).map(o => {
      const who = o.ofertado_display_name || shiftDisplayName(o);
      const mineTag = o.crm_key === state.user.crm_key ? ' (sua)' : '';
      return '<button type="button" class="offer-mini-chip" data-action="open-offer-shift" data-id="' + esc(o.id) + '">' +
        '<span class="mono">' + esc(fmtDateShortBR(o.data)) + ' ' + esc(o.slot) + '</span>' +
        '<span>· ' + esc(who) + mineTag + '</span>' +
      '</button>';
    }).join('') + (list.length > 5 ? '<span class="text-xs muted">+' + (list.length - 5) + ' oferta(s)</span>' : '');

    banner.classList.remove('hidden');
  }

  function switchView(view) {
    const adminOnly = ['fixed-schedule', 'finance-admin', 'logs', 'users', 'sectors', 'settings', 'audit'];
    let target = (adminOnly.indexOf(view) !== -1 && !isEffectiveCoord()) ? 'schedule' : view;
    const showComm = isEffectiveCoord() || isTrue((state.config || {}).phys_show_comm_team);
    if (!showComm && (target === 'notices' || target === 'team')) target = 'schedule';
    state.activeView = target;

    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.toggle('hidden', sec.id !== 'view-' + target);
    });
    const activeSec = $('view-' + target);
    if (activeSec) {
      activeSec.classList.remove('anim-in');
      void activeSec.offsetWidth;
      activeSec.classList.add('anim-in');
    }

    document.querySelectorAll('.nav-item[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === target);
    });
    document.querySelectorAll('.bottom-nav-item[data-view]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === target);
    });

    const meta = VIEW_META[target] || VIEW_META.overview;
    $('topbarTitle').textContent = meta.title;
    $('topbarSubtitle').textContent = meta.subtitle;

    const showMonth = target === 'overview' || target === 'schedule' || target === 'my-finance' || target === 'finance-admin';
    $('monthSwitcher').classList.toggle('hidden', !showMonth);

    closeActionMenus();
    closeMobileDrawer();
    syncChrome();
    renderActiveView();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function renderActiveView() {
    switch (state.activeView) {
      case 'overview':       renderOverview(); break;
      case 'schedule':       renderSchedule(); break;
      case 'offers':         renderOffersView(); break;
      case 'fixed-schedule': renderFixedScheduleView(); break;
      case 'logs':           renderLogs(); break;
      case 'notices':        renderNotices(); break;
      case 'team':           renderTeam(); break;
      case 'users':          renderUsers(); break;
      case 'sectors':        renderSectorsMgmt(); break;
      case 'settings':       renderSettings(); break;
      case 'audit':          renderAudit(); break;
      case 'my-finance':     if (window.PlantaoFinance) window.PlantaoFinance.loadMyFinance(); break;
      case 'finance-admin':  if (window.PlantaoFinance) window.PlantaoFinance.loadFinanceAdmin(); break;
      default:               renderOverview();
    }
    refreshIcons();
  }

  function startClock() {
    stopClock();
    updateLiveClockAndCards();
    state.clockTimer = setInterval(updateLiveClockAndCards, 30000);
  }

  function stopClock() {
    if (state.clockTimer) { clearInterval(state.clockTimer); state.clockTimer = null; }
  }

  function updateLiveClockAndCards() {
    if (!state.user) return;
    const now = nowPartsSP();
    if ($('liveClock')) $('liveClock').textContent = fmtDateBR(now.date) + ' · ' + now.time;
    if (state.activeView === 'overview') renderLiveGrid(now);
  }

  function closeActionMenus() {
    const panel = $('scheduleActionMenuPanel');
    const btn = $('scheduleActionMenuBtn');
    if (panel) panel.classList.add('hidden');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  /* ========================================================================
     6. View 1: Visão Geral
     ======================================================================== */

  function renderOverview() {
    const now = nowPartsSP();
    if ($('liveClock')) $('liveClock').textContent = fmtDateBR(now.date) + ' · ' + now.time;
    renderLiveGrid(now);

    const monthShifts = scopedShifts().filter(s => String(s.data || '').indexOf(state.monthKey) === 0 && s.status !== 'CANCELLED');
    const covered = monthShifts.filter(s => s.crm_key && (s.status === 'SCHEDULED' || s.status === 'OFFERED'));
    const interacted = monthShifts.filter(s => isTrue(s.interagido));
    const offers = scopedOffers();
    const myMonthCount = covered.filter(s => s.crm_key === state.user.crm_key).length;
    const unreadCount = scopedNotices().filter(n => isTrue(n.ativo) && state.readNoticeIds.indexOf(n.id) === -1).length;

    const kpis = isEffectiveCoord()
      ? [
          { label: 'Plantões no mês', value: covered.length, meta: fmtMonthLabel(state.monthKey), icon: 'calendar-check', color: 'blue' },
          { label: 'Ofertados agora', value: offers.length, meta: 'Aguardando aceite', icon: 'hand-helping', color: 'amber' },
          { label: 'Aceitos / Interagidos', value: interacted.length, meta: 'No mês selecionado', icon: 'arrow-left-right', color: 'teal' },
          { label: 'Regras fixas ativas', value: state.fixedRules.filter(r => isTrue(r.ativo)).length, meta: state.users.filter(u => u.status === 'PENDING').length + ' cadastro(s) pendente(s)', icon: 'calendar-sync', color: 'violet' }
        ]
      : [
          { label: 'Meus plantões', value: myMonthCount, meta: fmtMonthLabel(state.monthKey), icon: 'calendar-heart', color: 'blue' },
          { label: 'Ofertados no setor', value: offers.length, meta: 'Disponíveis p/ aceite', icon: 'hand-helping', color: 'amber' },
          { label: 'Interações no mês', value: interacted.length, meta: 'Passagens concluídas', icon: 'arrow-left-right', color: 'teal' },
          { label: 'Avisos não lidos', value: unreadCount, meta: 'No mural oficial', icon: 'megaphone', color: unreadCount ? 'red' : 'green' }
        ];

    $('kpiGrid').innerHTML = kpis.map(k =>
      '<div class="kpi-card">' +
        '<div>' +
          '<div class="kpi-label">' + esc(k.label) + '</div>' +
          '<div class="kpi-value">' + esc(k.value) + '</div>' +
          '<div class="kpi-meta">' + esc(k.meta) + '</div>' +
        '</div>' +
        '<div class="kpi-icon ' + k.color + '"><i data-lucide="' + k.icon + '"></i></div>' +
      '</div>'
    ).join('');

    renderOverviewCharts();

    const offersBox = $('overviewOffersBox');
    if (!offers.length) {
      offersBox.innerHTML = emptyHtml('check-circle-2', 'Nenhum plantão ofertado', 'Quando um colega ofertar um período, aparecerá aqui imediatamente.');
    } else {
      offersBox.innerHTML = '<div class="flex-col gap-2">' + offers.slice(0, 4).map(o => {
        const sec = getSector(o.setor_id);
        const isMine = o.crm_key === state.user.crm_key;
        return '<div class="flex items-center justify-between gap-2" style="padding:10px 12px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-subtle);">' +
          '<div style="min-width:0;">' +
            '<div class="text-sm font-bold">' + esc(fmtDateBR(o.data)) + ' · <span class="mono">' + esc(slotShort(o.slot)) + '</span></div>' +
            '<div class="text-xs muted">Ofertado por <strong>' + esc(o.ofertado_display_name || shiftDisplayName(o)) + '</strong> · ' + esc(sec ? sec.nome_curto : o.setor_id) + '</div>' +
          '</div>' +
          (isMine
            ? '<button type="button" class="btn btn-secondary btn-sm" data-action="cancel-offer" data-id="' + esc(o.id) + '">Retirar</button>'
            : '<button type="button" class="btn btn-warning btn-sm" data-action="accept-offer" data-id="' + esc(o.id) + '">Aceitar</button>') +
        '</div>';
      }).join('') + '</div>';
    }

    const actBox = $('overviewActivityBox');
    const items = [];
    interacted.slice().sort((a, b) => String(b.aceito_em || '').localeCompare(String(a.aceito_em || ''))).slice(0, 3).forEach(s => {
      items.push(
        '<div class="flex items-center justify-between gap-2" style="padding:10px 12px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-subtle);">' +
          '<div style="min-width:0;">' +
            '<div class="text-sm font-semibold truncate">⇄ ' + esc(s.ofertado_display_name || s.titular_original_display_name || '—') + ' → <strong>' + esc(shiftDisplayName(s)) + '</strong></div>' +
            '<div class="text-xs muted">' + esc(fmtDateBR(s.data)) + ' · ' + esc(slotShort(s.slot)) + '</div>' +
          '</div>' +
          '<span class="badge badge-teal">Aceito</span>' +
        '</div>'
      );
    });
    scopedNotices().filter(n => isTrue(n.ativo)).slice(0, 2).forEach(n => {
      const unread = state.readNoticeIds.indexOf(n.id) === -1;
      items.push(
        '<div class="flex items-center justify-between gap-2" style="padding:10px 12px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border-subtle);">' +
          '<div style="min-width:0;">' +
            '<div class="text-sm font-semibold truncate">' + esc(n.titulo) + '</div>' +
            '<div class="text-xs muted">' + esc(fmtDateTimeBR(n.criado_em)) + '</div>' +
          '</div>' +
          '<span class="badge ' + (unread ? 'badge-blue' : 'badge-slate') + '">' + (unread ? 'Novo' : 'Lido') + '</span>' +
        '</div>'
      );
    });
    actBox.innerHTML = items.length
      ? '<div class="flex-col gap-2">' + items.join('') + '</div>'
      : emptyHtml('sparkles', 'Tudo tranquilo', 'Nenhuma interação recente ou comunicado pendente.');
  }

  function renderLiveGrid(now) {
    const grid = $('liveGrid');
    if (!grid) return;
    const nowMin = timeToMin(now.time);
    const secs = activeVisibleSectors();
    if (!secs.length) {
      grid.innerHTML = '<div class="live-card"><div class="live-card-doc">Nenhum setor ativo.</div></div>';
      return;
    }

    const shifts = scopedShifts();
    grid.innerHTML = secs.map(sec => {
      const live = shifts.filter(s => s.setor_id === sec.id && isShiftLiveNow(s, now.date, nowMin));
      const dotColor = safeHex(sec.cor_hex);
      if (live.length) {
        const names = live.map(l => shiftDisplayName(l)).join(', ');
        const hours = live.map(l => slotShort(l.slot)).join(' · ');
        return '<div class="live-card">' +
          '<div class="live-card-sector"><span class="sector-dot" style="background:' + esc(dotColor) + ';"></span>' + esc(sec.nome_curto || sec.nome) + '</div>' +
          '<div class="live-card-doc">' + esc(names) + '</div>' +
          '<div class="live-card-meta">Em plantão · ' + esc(hours) + '</div>' +
        '</div>';
      }
      const next = shifts
        .filter(s => s.setor_id === sec.id && s.status !== 'CANCELLED' && s.crm_key && (s.data > now.date || (s.data === now.date && timeToMin(s.inicio) > nowMin)))
        .sort((a, b) => (a.data + a.slot).localeCompare(b.data + b.slot))[0];
      return '<div class="live-card">' +
        '<div class="live-card-sector"><span class="sector-dot" style="background:' + esc(dotColor) + ';"></span>' + esc(sec.nome_curto || sec.nome) + '</div>' +
        '<div class="live-card-doc">' + (next ? esc(shiftDisplayName(next)) : 'Sem escala agora') + '</div>' +
        '<div class="live-card-meta">' + (next ? 'Próximo: ' + esc(fmtDateShortBR(next.data)) + ' às ' + esc(next.slot) : 'Defina em Escala Fixa') + '</div>' +
      '</div>';
    }).join('');
  }

  function renderOverviewCharts() {
    if (typeof window.Chart === 'undefined') return;
    const textMuted = cssVar('--text-muted', '#64748B');
    const gridColor = cssVar('--border-subtle', '#EEF2F6');
    const monthShifts = scopedShifts().filter(s => String(s.data || '').indexOf(state.monthKey) === 0 && s.status !== 'CANCELLED');

    const ctx1 = $('chartDistribution');
    if (state.charts.dist) { state.charts.dist.destroy(); state.charts.dist = null; }
    if (ctx1) {
      let labels = [];
      let datasets = [];
      if (isEffectiveCoord()) {
        $('chartDistTitle').textContent = 'Cobertura por Setor';
        $('chartDistSubtitle').textContent = 'Escalados, ofertados e aceitos em ' + fmtMonthLabel(state.monthKey);
        const secs = activeVisibleSectors();
        labels = secs.map(s => s.nome_curto || s.nome);
        datasets = [
          { label: 'Escalados', data: secs.map(s => monthShifts.filter(p => p.setor_id === s.id && p.status === 'SCHEDULED' && !isTrue(p.interagido)).length), backgroundColor: secs.map(s => safeHex(s.cor_hex)), borderRadius: 6 },
          { label: 'Aceitos / Interagidos', data: secs.map(s => monthShifts.filter(p => p.setor_id === s.id && isTrue(p.interagido)).length), backgroundColor: '#0D9488', borderRadius: 6 },
          { label: 'Ofertados', data: secs.map(s => monthShifts.filter(p => p.setor_id === s.id && p.status === 'OFFERED').length), backgroundColor: '#D97706', borderRadius: 6 }
        ];
      } else {
        $('chartDistTitle').textContent = 'Plantões por Período';
        $('chartDistSubtitle').textContent = 'Distribuição no setor em ' + fmtMonthLabel(state.monthKey);
        labels = ['07:00 (6h)', '13:00 (6h)', '19:00 (12h)'];
        const mineCounts = SLOT_ORDER.map(sl => monthShifts.filter(p => p.slot === sl && p.crm_key === state.user.crm_key).length);
        const totalCounts = SLOT_ORDER.map(sl => monthShifts.filter(p => p.slot === sl && p.crm_key).length);
        datasets = [
          { label: 'Meus plantões', data: mineCounts, backgroundColor: '#2563EB', borderRadius: 6 },
          { label: 'Total do setor', data: totalCounts, backgroundColor: '#94A3B8', borderRadius: 6 }
        ];
      }

      state.charts.dist = new window.Chart(ctx1, {
        type: 'bar',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: textMuted, boxWidth: 12, font: { size: 11 } } } },
          scales: {
            x: { grid: { display: false }, ticks: { color: textMuted, font: { size: 11 } } },
            y: { beginAtZero: true, ticks: { precision: 0, color: textMuted, font: { size: 11 } }, grid: { color: gridColor } }
          }
        }
      });
    }

    const ctx2 = $('chartEquity');
    if (state.charts.equity) { state.charts.equity.destroy(); state.charts.equity = null; }
    if (ctx2) {
      const counts = {};
      monthShifts.filter(p => p.crm_key && (p.status === 'SCHEDULED' || p.status === 'OFFERED')).forEach(p => {
        counts[p.crm_key] = counts[p.crm_key] || { name: shiftDisplayName(p), count: 0, crm: p.crm_key };
        counts[p.crm_key].count++;
      });
      const ranked = Object.values(counts).sort((a, b) => b.count - a.count).slice(0, 8);
      if (!ranked.length) ranked.push({ name: 'Sem escalados', count: 0, crm: '' });

      state.charts.equity = new window.Chart(ctx2, {
        type: 'bar',
        data: {
          labels: ranked.map(r => r.name),
          datasets: [{
            label: 'Plantões no mês',
            data: ranked.map(r => r.count),
            backgroundColor: ranked.map(r => r.crm === state.user.crm_key ? '#2563EB' : '#0D9488'),
            borderRadius: 6
          }]
        },
        options: {
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            x: { beginAtZero: true, ticks: { precision: 0, color: textMuted, font: { size: 11 } }, grid: { color: gridColor } },
            y: { grid: { display: false }, ticks: { color: textMuted, font: { size: 11 } } }
          }
        }
      });
    }
  }

  /* ========================================================================
     7. View 2: Escala Mensal (3 Horários Fixos por Dia)
     ======================================================================== */

  function renderSectorTabs(containerId, currentValue, onPickAttr, allowAll) {
    const el = $(containerId);
    if (!el) return;
    const secs = activeVisibleSectors();
    if (!isEffectiveCoord()) {
      const s = secs[0];
      el.innerHTML = s
        ? '<span class="sector-tab active"><span class="sector-dot" style="background:' + esc(safeHex(s.cor_hex)) + ';"></span>' + esc(s.nome) + '</span>'
        : '';
      return;
    }
    const allBtn = allowAll
      ? '<button type="button" class="sector-tab' + (currentValue === 'ALL' ? ' active' : '') + '" data-' + onPickAttr + '="ALL">Todos os setores</button>'
      : '';
    el.innerHTML = allBtn + secs.map(s =>
      '<button type="button" class="sector-tab' + (currentValue === s.id ? ' active' : '') + '" data-' + onPickAttr + '="' + esc(s.id) + '">' +
      '<span class="sector-dot" style="background:' + esc(safeHex(s.cor_hex)) + ';"></span>' +
      esc(s.nome_curto || s.nome) +
      '</button>'
    ).join('');
  }

  function shiftMatchesFilters(s) {
    if (state.shiftStatus === 'OFFERED' && s.status !== 'OFFERED') return false;
    if (state.shiftStatus === 'INTERACTED' && !isTrue(s.interagido)) return false;
    if (state.shiftStatus === 'OPEN' && s.status !== 'OPEN') return false;
    if (state.shiftMineOnly && s.crm_key !== state.user.crm_key) return false;
    const q = state.shiftSearch.trim().toLowerCase();
    if (q) {
      const hay = [s.display_name, s.medico_nome, s.crm_key, fmtCrm(s.crm_key), s.slot, s.turno, s.ofertado_por_nome, s.aceito_por_nome].join(' ').toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  }

  function filteredMonthShifts() {
    return scopedShifts().filter(s => {
      if (String(s.data || '').indexOf(state.monthKey) !== 0) return false;
      if (isEffectiveCoord() && state.scheduleSectorFilter && state.scheduleSectorFilter !== 'ALL' && s.setor_id !== state.scheduleSectorFilter) return false;
      return shiftMatchesFilters(s);
    }).sort((a, b) => (a.data + ' ' + a.slot + ' ' + a.setor_id).localeCompare(b.data + ' ' + b.slot + ' ' + b.setor_id));
  }

  function renderSchedule() {
    const allowAll = state.calMode === 'table';
    if (isEffectiveCoord() && !allowAll && (!state.scheduleSectorFilter || state.scheduleSectorFilter === 'ALL')) {
      const firstSec = activeVisibleSectors()[0];
      if (firstSec) state.scheduleSectorFilter = firstSec.id;
    }

    renderSectorTabs('scheduleSectorTabs', state.scheduleSectorFilter, 'sched-sector', allowAll);
    const activeSec = getSector(isEffectiveCoord() ? state.scheduleSectorFilter : effectiveSectorId());
    $('scheduleSectionTitle').textContent = activeSec ? ('Escala · ' + activeSec.nome_curto) : 'Escala Mensal';
    $('scheduleSectionDesc').textContent = isEffectiveCoord()
      ? fmtMonthLabel(state.monthKey) + ' · Clique em qualquer horário para ajustar pontualmente ou configure em Escala Fixa.'
      : fmtMonthLabel(state.monthKey) + ' · Seu nome está destacado em azul. Clique no seu horário para ofertar ou em horários âmbar para aceitar.';

    document.querySelectorAll('[data-cal-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.calMode === state.calMode);
    });
    $('shiftMineOnlyBtn').classList.toggle('btn-primary', state.shiftMineOnly);
    $('shiftMineOnlyBtn').classList.toggle('btn-secondary', !state.shiftMineOnly);
    $('shiftMineOnlyBtn').setAttribute('aria-pressed', state.shiftMineOnly ? 'true' : 'false');

    $('scheduleCalendarWrap').classList.toggle('hidden', state.calMode !== 'calendar');
    $('scheduleTableWrap').classList.toggle('hidden', state.calMode !== 'table');

    if (state.calMode === 'calendar') {
      renderThreeSlotCalendar();
    } else {
      renderScheduleTable(filteredMonthShifts());
    }
    renderGlobalOffersBanner();
  }

  function renderThreeSlotCalendar() {
    const [year, month] = state.monthKey.split('-').map(Number);
    const first = new Date(year, month - 1, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const startDate = new Date(year, month - 1, 1 - startOffset, 12, 0, 0);
    const today = todayIso();
    const coord = isEffectiveCoord();
    const sectorId = coord ? state.scheduleSectorFilter : effectiveSectorId();

    const byKey = {};
    scopedShifts().forEach(s => {
      if (s.setor_id !== sectorId) return;
      if (String(s.data || '').indexOf(state.monthKey) !== 0) return;
      byKey[s.data + '|' + s.slot] = s;
    });

    const hasActiveFilter = state.shiftStatus !== 'ALL' || state.shiftMineOnly || state.shiftSearch.trim() !== '';
    const cells = [];

    for (let i = 0; i < totalCells; i++) {
      const dt = new Date(startDate.getTime() + i * 86400000);
      const dStr = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
      const otherMonth = dt.getMonth() !== month - 1;
      const isToday = dStr === today;
      const dow = dt.getDay();
      const isWeekend = dow === 0 || dow === 6;
      const nth = Math.floor((dt.getDate() - 1) / 7) + 1;
      const showFifthTag = !otherMonth && nth === 5;

      if (otherMonth) {
        cells.push(
          '<div class="cal-cell cal-other-month">' +
            '<div class="cal-cell-head"><span class="cal-day-num">' + dt.getDate() + '</span></div>' +
          '</div>'
        );
        continue;
      }

      const slotsHtml = SLOT_ORDER.map(slotKey => {
        const s = byKey[dStr + '|' + slotKey] || null;
        const isNight = slotKey === '19:00';

        let dimmed = false;
        if (hasActiveFilter) {
          if (!s) {
            dimmed = state.shiftStatus !== 'OPEN' || state.shiftMineOnly || state.shiftSearch.trim() !== '';
          } else {
            dimmed = !shiftMatchesFilters(s);
          }
        }

        const classes = ['cal-slot-row'];
        if (isNight) classes.push('slot-night');

        let labelName = '—';
        let flagHtml = '';
        let hoverCta = '';
        let interactive = false;
        let titleTip = slotLabel(slotKey);

        if (!s || !s.crm_key) {
          classes.push('slot-empty');
          labelName = (s && s.status === 'CANCELLED') ? 'CANCELADO' : (s && s.status === 'OPEN' ? 'VAGA' : '—');
          if (s && s.status === 'CANCELLED') classes.push('slot-cancelled');
          if (coord) {
            interactive = true;
            hoverCta = 'Definir';
          } else if (s && s.status === 'OPEN' && dStr >= today) {
            interactive = true;
            hoverCta = 'Assumir';
          }
        } else {
          labelName = shiftDisplayName(s);
          const isMine = s.crm_key === state.user.crm_key;
          const isOffered = s.status === 'OFFERED';
          const isInteracted = isTrue(s.interagido);
          const isCancelled = s.status === 'CANCELLED';

          if (isCancelled) classes.push('slot-cancelled');
          if (isOffered) {
            classes.push('slot-offered');
            flagHtml = '<span class="cal-slot-flag flag-offered" title="Plantão ofertado"></span>';
            titleTip += ' · Ofertado por ' + (s.ofertado_por_nome || s.medico_nome);
          } else if (isInteracted) {
            classes.push('slot-interacted');
            flagHtml = '<span class="cal-slot-flag flag-interacted" title="Interagido">⇄</span>';
            titleTip += ' · Assumido por ' + s.medico_nome + (s.ofertado_por_nome ? ' (ofertado por ' + s.ofertado_por_nome + ')' : '');
          }
          if (isMine && !isOffered) {
            classes.push('slot-mine');
            if (!flagHtml) flagHtml = '<span class="cal-slot-flag flag-mine" title="Seu plantão"></span>';
            titleTip += ' · Seu plantão';
          } else if (isMine && isOffered) {
            titleTip += ' · Sua oferta';
          }

          if (coord) {
            interactive = true;
            hoverCta = 'Editar';
          } else if (isOffered && !isMine && dStr >= today) {
            interactive = true;
            hoverCta = 'Aceitar';
          } else if (isOffered && isMine) {
            interactive = true;
            hoverCta = 'Oferta';
          } else if (isMine && s.status === 'SCHEDULED' && dStr >= today) {
            interactive = true;
            hoverCta = 'Ofertar';
          } else if (isInteracted) {
            interactive = true;
          }
        }

        classes.push(interactive ? 'slot-interactive' : 'slot-readonly');

        const dataAttrs = s
          ? 'data-action="slot-click" data-id="' + esc(s.id) + '" data-date="' + dStr + '" data-slot="' + slotKey + '" data-sector="' + esc(sectorId) + '"'
          : (coord ? 'data-action="slot-empty-click" data-date="' + dStr + '" data-slot="' + slotKey + '" data-sector="' + esc(sectorId) + '"' : '');

        return '<button type="button" class="' + classes.join(' ') + '"' +
          (dimmed ? ' style="opacity:0.25;"' : '') +
          ' title="' + esc(titleTip) + '" ' + dataAttrs + '>' +
          '<span class="cal-slot-time">' + slotKey + '</span>' +
          '<span class="cal-slot-name">' + esc(labelName) + '</span>' +
          flagHtml +
          (hoverCta ? '<span class="cal-slot-hover-cta">' + esc(hoverCta) + '</span>' : '') +
        '</button>';
      }).join('');

      cells.push(
        '<div class="cal-cell' + (isToday ? ' cal-today' : '') + (isWeekend ? ' cal-weekend' : '') + '">' +
          '<div class="cal-cell-head">' +
            '<span class="cal-day-num">' + dt.getDate() + '</span>' +
            (showFifthTag ? '<span class="cal-nth-tag" title="5ª ocorrência deste dia no mês">5º</span>' : '') +
          '</div>' +
          '<div class="cal-slots-stack">' + slotsHtml + '</div>' +
        '</div>'
      );
    }

    $('calendarGrid').innerHTML = cells.join('');
  }

  function renderScheduleTable(shifts) {
    const tbody = $('scheduleTableBody');
    if (!shifts.length) {
      tbody.innerHTML = '<tr><td colspan="7">' + emptyHtml('calendar-x', 'Nenhum plantão encontrado', 'Ajuste os filtros ou defina regras na Escala Fixa.') + '</td></tr>';
      return;
    }
    const today = todayIso();
    const coord = isEffectiveCoord();

    tbody.innerHTML = shifts.map(s => {
      const sec = getSector(s.setor_id);
      const st = SHIFT_STATUS_META[s.status] || { label: s.status, cls: 'badge-slate' };
      const isMine = s.crm_key === state.user.crm_key;
      const isOffered = s.status === 'OFFERED';
      const isInteracted = isTrue(s.interagido);

      const rowCls = isOffered ? 'row-offered' : (isInteracted ? 'row-interacted' : (isMine ? 'row-mine' : ''));
      const interactionText = isOffered
        ? 'Ofertado por ' + (s.ofertado_display_name || shiftDisplayName(s)) + (s.oferta_motivo ? ' — ' + s.oferta_motivo : '')
        : (isInteracted
            ? '⇄ ' + (s.ofertado_display_name || s.titular_original_display_name || '—') + ' → ' + shiftDisplayName(s)
            : (s.observacoes || '—'));

      let actionHtml = '';
      if (coord) {
        actionHtml = '<button type="button" class="btn btn-secondary btn-sm" data-action="slot-click" data-id="' + esc(s.id) + '" data-date="' + esc(s.data) + '" data-slot="' + esc(s.slot) + '" data-sector="' + esc(s.setor_id) + '">Editar</button>';
      } else if (isOffered && !isMine && s.data >= today) {
        actionHtml = '<button type="button" class="btn btn-warning btn-sm" data-action="accept-offer" data-id="' + esc(s.id) + '">Aceitar</button>';
      } else if (isOffered && isMine) {
        actionHtml = '<button type="button" class="btn btn-secondary btn-sm" data-action="cancel-offer" data-id="' + esc(s.id) + '">Retirar oferta</button>';
      } else if (isMine && s.status === 'SCHEDULED' && s.data >= today) {
        actionHtml = '<button type="button" class="btn btn-secondary btn-sm" data-action="slot-click" data-id="' + esc(s.id) + '" data-date="' + esc(s.data) + '" data-slot="' + esc(s.slot) + '" data-sector="' + esc(s.setor_id) + '">Ofertar</button>';
      } else if (s.status === 'OPEN' && s.data >= today) {
        actionHtml = '<button type="button" class="btn btn-primary btn-sm" data-action="claim-shift" data-id="' + esc(s.id) + '">Assumir</button>';
      }

      return '<tr class="' + rowCls + '">' +
        '<td class="mono font-semibold">' + esc(fmtDateBR(s.data)) + '</td>' +
        '<td class="mono">' + esc(slotShort(s.slot)) + '</td>' +
        '<td><span class="badge" style="background:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + '1F;color:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + ';">' + esc(sec ? sec.nome_curto : s.setor_id) + '</span></td>' +
        '<td>' + (s.crm_key ? '<div class="font-bold">' + esc(shiftDisplayName(s)) + (isMine ? ' <span class="badge badge-blue">Você</span>' : '') + '</div><div class="text-xs muted">' + esc(s.medico_nome) + '</div>' : '<span class="muted">Sem médico</span>') + '</td>' +
        '<td><span class="badge ' + st.cls + '">' + esc(st.label) + '</span>' + (isInteracted ? ' <span class="badge badge-teal">⇄</span>' : '') + '</td>' +
        '<td class="text-sm muted">' + esc(interactionText) + '</td>' +
        '<td class="no-print" style="text-align:right;">' + (actionHtml || '<span class="faint text-xs">—</span>') + '</td>' +
      '</tr>';
    }).join('');
  }

  /* ========================================================================
     8. View 3: Ofertas & Aceites
     ======================================================================== */

  function renderOffersView() {
    renderSectorTabs('offersSectorTabs', state.offersSectorFilter, 'offers-sector', true);
    document.querySelectorAll('[data-offers-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.offersTab === state.offersTab);
    });

    const today = todayIso();
    const grid = $('offersGrid');
    const secFilter = isEffectiveCoord() ? state.offersSectorFilter : effectiveSectorId();
    const filterBySector = (arr) => arr.filter(x => secFilter === 'ALL' || x.setor_id === secFilter);

    if (state.offersTab === 'AVAILABLE') {
      const list = filterBySector(scopedOffers());
      if (!list.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('hand-helping', 'Nenhum plantão sendo ofertado no momento', 'Quando algum plantonista ofertar um período, ele ficará destacado aqui para aceite.') + '</div>';
        return;
      }
      grid.innerHTML = list.map(o => renderOfferCardHtml(o)).join('');
      return;
    }

    if (state.offersTab === 'MINE') {
      const myOffers = filterBySector(scopedOffers().filter(o => o.crm_key === state.user.crm_key));
      if (!myOffers.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('calendar-check', 'Você não tem ofertas abertas', 'Clique em "Ofertar meu plantão" ou clique diretamente no seu nome na Escala Mensal.') + '</div>';
        return;
      }
      grid.innerHTML = myOffers.map(o => renderOfferCardHtml(o)).join('');
      return;
    }

    if (state.offersTab === 'INTERACTED') {
      const interacted = filterBySector(scopedShifts().filter(s => isTrue(s.interagido)))
        .sort((a, b) => String(b.aceito_em || b.data).localeCompare(String(a.aceito_em || a.data)));
      if (!interacted.length) {
        grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('arrow-left-right', 'Nenhuma passagem registrada neste mês', 'Plantões ofertados e aceitos por colegas aparecem aqui com histórico completo.') + '</div>';
        return;
      }
      grid.innerHTML = interacted.map(s => {
        const sec = getSector(s.setor_id);
        return '<div class="interacted-card">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<span class="badge" style="background:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + '1F;color:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + ';">' + esc(sec ? sec.nome_curto : s.setor_id) + '</span>' +
            '<span class="badge badge-teal">⇄ Aceito</span>' +
          '</div>' +
          '<div class="font-bold" style="font-size:1.02rem;">' + esc(fmtDateBR(s.data)) + ' · <span class="mono">' + esc(slotShort(s.slot)) + '</span></div>' +
          '<div class="offer-card-meta">' +
            '<div><span class="muted">Ofertado por:</span> <strong>' + esc(s.ofertado_por_nome || s.titular_original_nome || '—') + '</strong></div>' +
            '<div><span class="muted">Assumido por:</span> <strong>' + esc(s.aceito_por_nome || s.medico_nome) + '</strong></div>' +
            (s.aceito_em ? '<div class="text-xs muted">Confirmado em ' + esc(fmtDateTimeBR(s.aceito_em)) + '</div>' : '') +
          '</div>' +
        '</div>';
      }).join('');
      return;
    }

    const openList = filterBySector(scopedShifts().filter(s => s.status === 'OPEN' && s.data >= today))
      .sort((a, b) => (a.data + a.slot).localeCompare(b.data + b.slot));
    if (!openList.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('check-circle-2', 'Nenhuma vaga aberta', 'Todos os períodos futuros estão preenchidos.') + '</div>';
      return;
    }
    grid.innerHTML = openList.map(s => {
      const sec = getSector(s.setor_id);
      return '<div class="offer-card">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="badge" style="background:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + '1F;color:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + ';">' + esc(sec ? sec.nome_curto : s.setor_id) + '</span>' +
          '<span class="badge badge-slate">Vaga aberta</span>' +
        '</div>' +
        '<div class="font-bold" style="font-size:1.05rem;">' + esc(fmtDateBR(s.data)) + '</div>' +
        '<div class="mono text-sm muted">' + esc(slotLabel(s.slot)) + '</div>' +
        '<button type="button" class="btn btn-primary btn-sm mt-2" data-action="claim-shift" data-id="' + esc(s.id) + '"><i data-lucide="check"></i>Assumir vaga</button>' +
      '</div>';
    }).join('');
  }

  function renderOfferCardHtml(o) {
    const sec = getSector(o.setor_id);
    const isMine = o.crm_key === state.user.crm_key;
    const color = safeHex(sec ? sec.cor_hex : '#2563EB');
    return '<div class="offer-card' + (isMine ? ' offer-mine' : '') + '">' +
      '<div class="flex items-center justify-between gap-2">' +
        '<span class="badge" style="background:' + esc(color) + '1F;color:' + esc(color) + ';">' + esc(sec ? sec.nome_curto : o.setor_id) + '</span>' +
        '<span class="badge ' + (isMine ? 'badge-blue' : 'badge-amber') + '">' + (isMine ? 'Sua oferta' : 'Ofertado') + '</span>' +
      '</div>' +
      '<div class="font-bold" style="font-size:1.06rem;">' + esc(fmtDateBR(o.data)) + '</div>' +
      '<div class="mono text-sm muted">' + esc(slotLabel(o.slot)) + '</div>' +
      '<div class="offer-card-meta">' +
        '<div><span class="muted">Quem oferta:</span> <strong>' + esc(o.ofertado_por_nome || o.medico_nome) + '</strong></div>' +
        '<div class="text-xs muted">CRM: <span class="mono">' + esc(fmtCrm(o.ofertado_por_crm || o.crm_key)) + '</span>' + (o.ofertado_em ? ' · em ' + esc(fmtDateTimeBR(o.ofertado_em)) : '') + '</div>' +
        (o.oferta_motivo ? '<div class="text-xs" style="margin-top:4px;"><em>"' + esc(o.oferta_motivo) + '"</em></div>' : '') +
      '</div>' +
      '<div class="flex items-center gap-2 mt-1">' +
        (isMine
          ? '<button type="button" class="btn btn-secondary btn-sm btn-block" data-action="cancel-offer" data-id="' + esc(o.id) + '"><i data-lucide="undo-2"></i>Retirar oferta</button>'
          : '<button type="button" class="btn btn-warning btn-sm btn-block" data-action="accept-offer" data-id="' + esc(o.id) + '"><i data-lucide="check"></i>Aceitar este plantão</button>') +
      '</div>' +
    '</div>';
  }

  /* ========================================================================
     9. View 4: Escala Fixa (Coordenador)
     ======================================================================== */

  function renderFixedScheduleView() {
    renderSectorTabs('fixedSectorTabs', state.fixedSectorFilter, 'fixed-sector', true);
    const list = state.fixedRules.filter(r => {
      if (state.fixedSectorFilter !== 'ALL' && r.setor_id !== state.fixedSectorFilter) return false;
      if (state.fixedDayFilter !== 'ALL' && String(r.dia_semana) !== state.fixedDayFilter) return false;
      if (state.fixedSlotFilter !== 'ALL' && r.slot !== state.fixedSlotFilter) return false;
      return true;
    }).sort((a, b) => {
      const dowOrder = (d) => (Number(d) === 0 ? 7 : Number(d));
      const dDiff = dowOrder(a.dia_semana) - dowOrder(b.dia_semana);
      if (dDiff !== 0) return dDiff;
      const sDiff = SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot);
      if (sDiff !== 0) return sDiff;
      return String(a.ocorrencias || 'ALL').localeCompare(String(b.ocorrencias || 'ALL'));
    });

    const grid = $('fixedRulesGrid');
    if (!list.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('calendar-sync', 'Nenhuma regra de escala fixa cadastrada', 'Clique em "Nova regra fixa" para definir os plantonistas recorrentes por dia, semana do mês (1ª a 5ª) e horário.') + '</div>';
      return;
    }

    grid.innerHTML = list.map(r => {
      const sec = getSector(r.setor_id);
      const color = safeHex(sec ? sec.cor_hex : '#2563EB');
      const ativo = isTrue(r.ativo);
      const isSpecific = r.ocorrencias && r.ocorrencias !== 'ALL';
      return '<div class="fixed-rule-card' + (ativo ? '' : ' rule-inactive') + '" style="border-top-color:' + esc(color) + ';">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="badge" style="background:' + esc(color) + '1F;color:' + esc(color) + ';">' + esc(sec ? sec.nome_curto : r.setor_id) + '</span>' +
          '<div class="flex items-center gap-1">' +
            (isSpecific ? '<span class="badge badge-violet">Específica</span>' : '<span class="badge badge-blue">Semanal</span>') +
            (!ativo ? '<span class="badge badge-slate">Inativa</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="font-bold" style="font-size:1.02rem;">' + esc(r.display_name || fallbackDisplayName(r.medico_nome)) + ' <span class="text-xs muted font-semibold">(' + esc(r.medico_nome) + ')</span></div>' +
        '<div class="text-sm font-semibold" style="color:var(--text-secondary);">' + esc(fmtRuleRecurrenceText(r.dia_semana, r.ocorrencias, r.slot)) + '</div>' +
        ((r.vigencia_inicio || r.vigencia_fim)
          ? '<div class="text-xs mono muted">Vigência: ' + esc(r.vigencia_inicio ? fmtDateBR(r.vigencia_inicio) : 'início') + ' até ' + esc(r.vigencia_fim ? fmtDateBR(r.vigencia_fim) : 'indeterminado') + '</div>'
          : '<div class="text-xs muted">Válida continuamente para todos os próximos meses</div>') +
        (r.observacoes ? '<div class="text-xs muted">' + esc(r.observacoes) + '</div>' : '') +
        '<div class="flex justify-end gap-2 mt-1">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="edit-fixed-rule" data-id="' + esc(r.id) + '"><i data-lucide="pencil"></i>Editar</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  /* ========================================================================
     10. Views Restantes: Logs, Avisos, Equipe, Usuários, Setores, Config, Auditoria
     ======================================================================== */

  function renderLogs() {
    $('lgpdBannerText').textContent = state.config.aviso_lgpd ||
      'Não registre nomes, CPF, prontuário ou dados clínicos identificáveis de pacientes neste campo (LGPD).';
    if (!$('logDate').value) $('logDate').value = todayIso();

    const secSel = $('logSector');
    const prevSec = secSel.value;
    const secs = activeVisibleSectors();
    secSel.innerHTML = secs.map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>').join('');
    if (prevSec && secs.some(s => s.id === prevSec)) secSel.value = prevSec;
    else if (secs.length) secSel.value = secs[0].id;

    populateLogDoctorsAndShifts();

    const tbody = $('logsTableBody');
    if (!state.logs.length) {
      tbody.innerHTML = '<tr><td colspan="5">' + emptyHtml('clipboard-list', 'Sem registros ainda', 'Preencha o formulário ao lado para gravar um registro operacional.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = state.logs.slice(0, 60).map(l =>
      '<tr>' +
        '<td class="mono font-semibold">' + esc(fmtDateBR(l.data)) + '</td>' +
        '<td><div class="font-semibold">' + esc(l.medico_nome) + '</div><div class="crm-chip mt-1">' + esc(fmtCrm(l.crm_key)) + '</div></td>' +
        '<td class="mono">' + esc(l.checkin_em || '—') + ' – ' + esc(l.checkout_em || '—') + '</td>' +
        '<td class="mono font-semibold">' + esc(l.qtd_exames || '0') + '</td>' +
        '<td class="text-sm muted">' + esc(l.ocorrencias || '—') + '</td>' +
      '</tr>'
    ).join('');
  }

  function populateLogDoctorsAndShifts() {
    const sid = $('logSector').value;
    const dt = $('logDate').value;
    const docs = state.peers.filter(p => !sid || p.setor_id === sid)
      .sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo)));
    $('logDoctor').innerHTML = docs.map(d =>
      '<option value="' + esc(d.crm_key) + '">' + esc(d.nome_completo) + ' (' + esc(fmtCrm(d.crm_key)) + ')</option>'
    ).join('');

    const matches = state.shifts.filter(s => (!sid || s.setor_id === sid) && (!dt || s.data === dt) && s.crm_key);
    $('logShiftId').innerHTML = '<option value="">Sem vínculo específico</option>' +
      matches.map(s =>
        '<option value="' + esc(s.id) + '" data-ini="' + esc(s.inicio) + '" data-fim="' + esc(s.fim) + '" data-crm="' + esc(s.crm_key) + '">' +
        esc(slotShort(s.slot)) + ' · ' + esc(shiftDisplayName(s)) +
        '</option>'
      ).join('');
  }

  function renderNotices() {
    document.querySelectorAll('[data-notice-filter]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.noticeFilter === state.noticeFilter);
    });
    const coord = isEffectiveCoord();
    const list = scopedNotices().filter(n => {
      const ativo = isTrue(n.ativo);
      const unread = state.readNoticeIds.indexOf(n.id) === -1;
      if (state.noticeFilter === 'ARCHIVED') return coord && !ativo;
      if (state.noticeFilter === 'UNREAD') return ativo && unread;
      return ativo;
    }).sort((a, b) => {
      const pinDiff = (isTrue(b.fixado) ? 1 : 0) - (isTrue(a.fixado) ? 1 : 0);
      return pinDiff !== 0 ? pinDiff : String(b.criado_em || '').localeCompare(String(a.criado_em || ''));
    });

    const wrap = $('noticeList');
    if (!list.length) {
      wrap.innerHTML = emptyHtml('megaphone', 'Nenhum aviso nesta categoria', 'Novos comunicados da Coordenação aparecerão aqui.');
      return;
    }

    wrap.innerHTML = list.map(n => {
      const prio = NOTICE_PRIO_META[n.prioridade] || NOTICE_PRIO_META.NORMAL;
      const unread = state.readNoticeIds.indexOf(n.id) === -1;
      const ativo = isTrue(n.ativo);
      const sec = n.setor_id === 'ALL' ? null : getSector(n.setor_id);
      const ackCount = state.noticeAckCounts[n.id] || 0;
      return '<article class="notice-card ' + prio.cardCls + (unread && ativo ? ' notice-unread' : '') + (!ativo ? ' notice-archived' : '') + '">' +
        '<div class="flex items-center justify-between flex-wrap gap-2">' +
          '<div class="flex items-center flex-wrap gap-2">' +
            (isTrue(n.fixado) ? '<span class="badge badge-slate"><i data-lucide="pin" style="width:12px;height:12px;"></i>Fixado</span>' : '') +
            '<span class="badge ' + prio.cls + '">' + esc(prio.label) + '</span>' +
            '<span class="badge badge-slate">' + esc(n.setor_id === 'ALL' ? 'Todos os setores' : (sec ? sec.nome_curto : n.setor_id)) + '</span>' +
            (unread && ativo ? '<span class="badge badge-blue">Novo</span>' : '') +
          '</div>' +
          (coord ? '<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-notice" data-id="' + esc(n.id) + '" data-active="' + (ativo ? '0' : '1') + '">' + (ativo ? 'Arquivar' : 'Reativar') + '</button>' : '') +
        '</div>' +
        '<h3 class="card-title mt-3">' + esc(n.titulo) + '</h3>' +
        '<div class="notice-body">' + esc(n.conteudo) + '</div>' +
        '<div class="notice-foot">' +
          '<span>Publicado por <strong>' + esc(n.autor_nome) + '</strong> · ' + esc(fmtDateTimeBR(n.criado_em)) + (coord ? ' · ' + ackCount + ' ciência(s)' : '') + '</span>' +
          (ativo
            ? (unread
                ? '<button type="button" class="btn btn-primary btn-sm" data-action="ack-notice" data-id="' + esc(n.id) + '"><i data-lucide="check"></i>Confirmar leitura</button>'
                : '<span class="badge badge-green"><i data-lucide="check-check" style="width:12px;height:12px;"></i>Ciente</span>')
            : '<span class="badge badge-slate">Arquivado</span>') +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderTeam() {
    renderSectorTabs('teamSectorTabs', state.teamSectorFilter, 'team-sector', true);
    const q = state.teamSearch.trim().toLowerCase();
    const list = scopedPeers().filter(p => {
      if (isEffectiveCoord() && state.teamSectorFilter !== 'ALL' && p.setor_id !== state.teamSectorFilter) return false;
      if (q) {
        const hay = [p.nome_completo, p.display_name, p.crm_key, fmtCrm(p.crm_key)].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo)));

    const grid = $('teamGrid');
    if (!list.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;">' + emptyHtml('users', 'Nenhum médico encontrado', 'Verifique o termo de busca ou filtro de setor.') + '</div>';
      return;
    }

    grid.innerHTML = list.map(p => {
      const sec = getSector(p.setor_id);
      const color = safeHex(sec ? sec.cor_hex : '#2563EB');
      return '<div class="member-card">' +
        '<div class="avatar" style="background:' + esc(color) + ';">' + esc(initials(p.nome_completo)) + '</div>' +
        '<div style="min-width:0;flex:1;">' +
          '<div class="font-bold truncate">' + esc(p.nome_completo) + '</div>' +
          '<div class="flex items-center flex-wrap gap-1 mt-1">' +
            '<span class="badge badge-blue">' + esc(p.display_name || fallbackDisplayName(p.nome_completo)) + '</span>' +
            '<span class="crm-chip">' + esc(fmtCrm(p.crm_key)) + '</span>' +
            (p.perfil === 'COORDINATOR' ? '<span class="badge badge-violet">Coord.</span>' : '') +
          '</div>' +
          '<div class="text-xs muted mt-1">' + esc(sec ? sec.nome_curto : p.setor_id) + '</div>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderUsers() {
    document.querySelectorAll('[data-user-filter]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.userFilter === state.userFilter);
    });
    const q = state.userSearch.trim().toLowerCase();
    const list = state.users.filter(u => {
      if (state.userFilter !== 'ALL' && u.status !== state.userFilter) return false;
      if (q) {
        const hay = [u.nome_completo, u.display_name, u.crm_key, fmtCrm(u.crm_key), u.email, u.setor_id].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    }).sort((a, b) => {
      const order = { PENDING: 0, ACTIVE: 1, BLOCKED: 2 };
      const diff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
      return diff !== 0 ? diff : String(a.nome_completo).localeCompare(String(b.nome_completo));
    });

    const tbody = $('usersTableBody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="7">' + emptyHtml('user-x', 'Nenhum usuário encontrado', 'Altere os filtros para visualizar outros cadastros.') + '</td></tr>';
      return;
    }

    tbody.innerHTML = list.map(u => {
      const sec = getSector(u.setor_id);
      const st = USER_STATUS_META[u.status] || { label: u.status, cls: 'badge-slate' };
      return '<tr>' +
        '<td><div class="font-semibold">' + esc(u.nome_completo) + '</div><div class="text-xs muted">' + esc(u.email || u.telefone || 'Sem contato') + '</div></td>' +
        '<td><span class="badge badge-blue">' + esc(u.display_name || fallbackDisplayName(u.nome_completo)) + '</span></td>' +
        '<td><span class="crm-chip">' + esc(fmtCrm(u.crm_key)) + '</span></td>' +
        '<td>' + esc(sec ? sec.nome_curto : u.setor_id) + '</td>' +
        '<td><span class="badge ' + (u.perfil === 'COORDINATOR' ? 'badge-violet' : 'badge-slate') + '">' + (u.perfil === 'COORDINATOR' ? 'Coordenador' : 'Plantonista') + '</span></td>' +
        '<td><span class="badge ' + st.cls + '">' + esc(st.label) + '</span></td>' +
        '<td style="text-align:right;"><div class="row-actions">' +
          (u.status === 'PENDING' ? '<button type="button" class="btn btn-success btn-sm" data-action="quick-approve-user" data-crm="' + esc(u.crm_key) + '">Aprovar</button>' : '') +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="edit-user" data-crm="' + esc(u.crm_key) + '">Gerenciar</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderSectorsMgmt() {
    $('sectorMgmtGrid').innerHTML = state.sectors.map(s => {
      const color = safeHex(s.cor_hex);
      const ativo = isTrue(s.ativo);
      return '<div class="sector-mgmt-card" style="border-top-color:' + esc(color) + ';">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="crm-chip">' + esc(s.id) + '</span>' +
          '<span class="badge ' + (ativo ? 'badge-green' : 'badge-slate') + '">' + (ativo ? 'Ativo' : 'Inativo') + '</span>' +
        '</div>' +
        '<div class="font-bold" style="font-size:1.05rem;">' + esc(s.nome) + '</div>' +
        '<div class="text-sm muted">' + esc(s.especialidade || 'Especialidade não informada') + ' · Ordem ' + esc(s.ordem || '1') + '</div>' +
        '<div class="text-xs mono muted">Turnos: ' + esc(s.turnos_padrao || '07:00-13:00;13:00-19:00;19:00-07:00') + '</div>' +
        '<div class="flex justify-end mt-1">' +
          '<button type="button" class="btn btn-secondary btn-sm" data-action="edit-sector" data-id="' + esc(s.id) + '"><i data-lucide="pencil"></i>Editar</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderSettings() {
    const cfg = state.config || {};
    $('cfgAppName').value = cfg.app_name || 'PlantãoImagem';
    $('cfgHospitalName').value = cfg.hospital_nome || 'Diagnóstico por Imagem';
    $('cfgFriendlyLink').value = cfg.link_amigavel || '';
    $('cfgSessionTtl').value = cfg.sessao_ttl_segundos || 21600;
    $('cfgLgpdNotice').value = cfg.aviso_lgpd || '';
    $('cfgRequireApproval').checked = Boolean(cfg.exigir_aprovacao_cadastro);
    $('cfgNotifActive').checked = Boolean(cfg.notif_email_ativo);
    $('cfgNotifCoordEmail').value = cfg.notif_email_coordenador || '';
    $('cfgNotifNewUser').checked = Boolean(cfg.notif_novo_cadastro);
    $('cfgNotifOfferSector').checked = Boolean(cfg.notif_oferta_setor);
    $('cfgNotifOfferAccept').checked = Boolean(cfg.notif_aceite_oferta);
    if ($('cfgNotifNfReleased'))     $('cfgNotifNfReleased').checked     = Boolean(cfg.notif_nf_liberada);
    if ($('cfgPhysShowChartDist'))   $('cfgPhysShowChartDist').checked   = isTrue(cfg.phys_show_chart_dist);
    if ($('cfgPhysShowChartEquity')) $('cfgPhysShowChartEquity').checked = isTrue(cfg.phys_show_chart_equity);
    if ($('cfgPhysShowCommTeam'))    $('cfgPhysShowCommTeam').checked    = isTrue(cfg.phys_show_comm_team);

    $('previewSectorSelect').innerHTML = activeVisibleSectors().map(s =>
      '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>'
    ).join('');

    const shareUrl = String(cfg.link_amigavel || '').trim();
    $('shareLinkInput').value = shareUrl;
    renderQrCode(shareUrl);
  }

  function renderQrCode(url) {
    const box = $('qrCodeContainer');
    box.innerHTML = '';
    if (!url) {
      box.innerHTML = '<div class="text-xs muted text-center" style="max-width:210px;padding:12px;">Informe o link /exec ou link amigável e salve para gerar o QR Code.</div>';
      return;
    }
    if (typeof window.QRCode === 'undefined') {
      box.innerHTML = '<div class="text-xs muted">Biblioteca de QR Code indisponível.</div>';
      return;
    }
    try {
      new window.QRCode(box, { text: url, width: 176, height: 176, colorDark: '#0F172A', colorLight: '#FFFFFF', correctLevel: window.QRCode.CorrectLevel.M });
    } catch (_) {
      box.innerHTML = '<div class="text-xs muted">Verifique se a URL informada é válida.</div>';
    }
  }

  function renderAudit() {
    const q = state.auditSearch.trim().toLowerCase();
    const list = state.audit.filter(a => {
      if (!q) return true;
      const hay = [a.acao, a.ator_nome, a.ator_crm_key, a.entidade, a.entidade_id, a.setor_id, a.detalhes].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    const tbody = $('auditTableBody');
    if (!list.length) {
      tbody.innerHTML = '<tr><td colspan="6">' + emptyHtml('history', 'Lista de auditoria vazia', 'As alterações administrativas aparecem automaticamente aqui.') + '</td></tr>';
      return;
    }
    tbody.innerHTML = list.slice(0, 120).map(a =>
      '<tr>' +
        '<td class="mono text-xs">' + esc(fmtDateTimeBR(a.data_hora)) + '</td>' +
        '<td><div class="font-semibold text-sm">' + esc(a.ator_nome) + '</div><div class="crm-chip mt-1">' + esc(fmtCrm(a.ator_crm_key)) + '</div></td>' +
        '<td><span class="badge badge-slate mono">' + esc(a.acao) + '</span></td>' +
        '<td class="text-xs mono">' + esc(a.entidade) + ' · ' + esc(a.entidade_id) + '</td>' +
        '<td class="text-xs">' + esc(a.setor_id) + '</td>' +
        '<td class="text-xs mono muted" style="max-width:260px;overflow-wrap:anywhere;">' + esc(a.detalhes) + '</td>' +
      '</tr>'
    ).join('');
  }

  /* ========================================================================
     11. Modais: Plantão, Ofertar (Mês->Dia->Período), Exportar, Auditoria, Fixa
     ======================================================================== */

  function openModal(id) { $(id).classList.remove('hidden'); refreshIcons(); }
  function closeModal(id) { $(id).classList.add('hidden'); }
  function closeAllModals() { document.querySelectorAll('.modal-backdrop').forEach(m => m.classList.add('hidden')); }

  function openConfirm(opts) {
    $('confirmModalTitle').textContent = opts.title || 'Confirmar ação';
    $('confirmModalMessage').textContent = opts.message || '';
    const okBtn = $('confirmModalOkBtn');
    okBtn.textContent = opts.okText || 'Confirmar';
    okBtn.className = 'btn ' + (opts.okClass || 'btn-primary');
    $('confirmModalNote').value = '';
    if (opts.showNote) {
      $('confirmModalNoteLabel').textContent = opts.noteLabel || 'Observação (opcional)';
      $('confirmModalNote').placeholder = opts.notePlaceholder || 'Adicione uma observação...';
      $('confirmModalNoteWrap').classList.remove('hidden');
    } else {
      $('confirmModalNoteWrap').classList.add('hidden');
    }
    state.confirmCallback = opts.onConfirm || null;
    openModal('confirmModal');
  }

  function populateDoctorSelect(selectEl, sectorId, selectedCrm, allowEmpty) {
    const docs = state.peers.filter(p => !sectorId || p.setor_id === sectorId)
      .sort((a, b) => String(a.nome_completo).localeCompare(String(b.nome_completo)));
    const emptyOpt = allowEmpty ? '<option value="">— Vaga aberta (sem médico) —</option>' : '<option value="">Selecione o médico...</option>';
    selectEl.innerHTML = emptyOpt + docs.map(d =>
      '<option value="' + esc(d.crm_key) + '"' + (d.crm_key === selectedCrm ? ' selected' : '') + '>' +
      esc(d.nome_completo) + ' [' + esc(d.display_name || fallbackDisplayName(d.nome_completo)) + '] · ' + esc(fmtCrm(d.crm_key)) +
      '</option>'
    ).join('');
  }

  function findShiftByIdOrKey(id, sectorId, dateStr, slotKey) {
    let hit = state.shifts.find(s => s.id === id) || state.offers.find(o => o.id === id);
    if (!hit && sectorId && dateStr && slotKey) {
      hit = state.shifts.find(s => s.setor_id === sectorId && s.data === dateStr && s.slot === slotKey);
    }
    return hit || null;
  }

  function openShiftModal(shiftObj, presetDate, presetSlot, presetSector) {
    const coord = isEffectiveCoord();
    const today = todayIso();

    if (!coord) {
      if (!shiftObj) return;
      const sec = getSector(shiftObj.setor_id);
      const st = SHIFT_STATUS_META[shiftObj.status] || { label: shiftObj.status, cls: 'badge-slate' };
      const isMine = shiftObj.crm_key === state.user.crm_key;
      const isOffered = shiftObj.status === 'OFFERED';
      const isInteracted = isTrue(shiftObj.interagido);
      const isFutureOrToday = shiftObj.data >= today;

      $('shiftModalTitle').textContent = isOffered
        ? (isMine ? 'Sua Oferta de Plantão' : 'Plantão Ofertado no Setor')
        : (isMine ? 'Seu Plantão' : 'Detalhes do Plantão');

      $('shiftEditFields').classList.add('hidden');
      $('shiftReadonlyDetails').classList.remove('hidden');

      let extraHtml = '';
      if (isOffered) {
        extraHtml += '<div class="offer-info-box">' +
          '<strong>Plantão sendo ofertado</strong> por <strong>' + esc(shiftObj.ofertado_por_nome || shiftObj.medico_nome) + '</strong> (' + esc(fmtCrm(shiftObj.ofertado_por_crm || shiftObj.crm_key)) + ').' +
          (shiftObj.oferta_motivo ? '<div class="mt-1">Observação: "' + esc(shiftObj.oferta_motivo) + '"</div>' : '') +
        '</div>';
      } else if (isInteracted) {
        extraHtml += '<div class="interaction-box">' +
          '<strong>⇄ Plantão interagido:</strong> ofertado por <strong>' + esc(shiftObj.ofertado_por_nome || shiftObj.titular_original_nome || '—') +
          '</strong> e assumido por <strong>' + esc(shiftObj.aceito_por_nome || shiftObj.medico_nome) + '</strong>' +
          (shiftObj.aceito_em ? ' em ' + esc(fmtDateTimeBR(shiftObj.aceito_em)) : '') + '.' +
          (!isMine ? '<div class="mt-1">Apenas o titular atual (ou a Coordenação) pode interagir neste plantão.</div>' : '') +
        '</div>';
      }

      const canOffer = isMine && shiftObj.status === 'SCHEDULED' && isFutureOrToday;
      if (canOffer) {
        extraHtml += '<div class="form-group mt-1">' +
          '<label class="form-label" for="inlineOfferReason">Motivo / observação da oferta <span class="faint">(opcional)</span></label>' +
          '<textarea id="inlineOfferReason" class="form-control" maxlength="300" placeholder="Ex.: viagem, congresso, disponibilidade de troca..."></textarea>' +
          '<div class="form-hint">Ao ofertar, os colegas do setor serão sinalizados e poderão aceitar imediatamente.</div>' +
        '</div>';
      }

      $('shiftReadonlyDetails').innerHTML =
        '<div class="flex-col gap-3">' +
          '<div class="flex items-center justify-between gap-2">' +
            '<span class="badge" style="background:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + '1F;color:' + esc(safeHex(sec ? sec.cor_hex : '#2563EB')) + ';">' + esc(sec ? sec.nome : shiftObj.setor_id) + '</span>' +
            '<span class="badge ' + st.cls + '">' + esc(st.label) + '</span>' +
          '</div>' +
          '<div>' +
            '<div class="font-bold" style="font-size:1.15rem;">' + esc(fmtDateBR(shiftObj.data)) + '</div>' +
            '<div class="mono muted text-sm">' + esc(slotLabel(shiftObj.slot)) + '</div>' +
          '</div>' +
          '<div style="padding:12px 14px;border-radius:12px;background:var(--bg-subtle);border:1px solid var(--border);">' +
            '<div class="text-xs muted">Plantonista atual</div>' +
            '<div class="font-bold mt-1">' + esc(shiftObj.crm_key ? (shiftDisplayName(shiftObj) + ' — ' + shiftObj.medico_nome) : 'Vaga aberta') + '</div>' +
            (shiftObj.crm_key ? '<div class="crm-chip mt-1">' + esc(fmtCrm(shiftObj.crm_key)) + '</div>' : '') +
          '</div>' +
          extraHtml +
        '</div>';

      const fBtns = ['<button type="button" class="btn btn-secondary" data-close-modal="shiftModal">Fechar</button>'];
      if (canOffer) {
        fBtns.push('<button type="button" class="btn btn-warning" id="btnOfferInsideModal"><i data-lucide="hand-helping"></i>Ofertar este plantão</button>');
      } else if (isOffered && isMine) {
        fBtns.push('<button type="button" class="btn btn-secondary" data-action="cancel-offer" data-id="' + esc(shiftObj.id) + '"><i data-lucide="undo-2"></i>Retirar oferta</button>');
      } else if (isOffered && !isMine && isFutureOrToday) {
        fBtns.push('<button type="button" class="btn btn-warning" data-action="accept-offer" data-id="' + esc(shiftObj.id) + '"><i data-lucide="check"></i>Aceitar plantão</button>');
      } else if (shiftObj.status === 'OPEN' && isFutureOrToday) {
        fBtns.push('<button type="button" class="btn btn-primary" data-action="claim-shift" data-id="' + esc(shiftObj.id) + '">Assumir vaga</button>');
      }
      $('shiftModalFooter').innerHTML = fBtns.join('');

      const offerBtn = $('btnOfferInsideModal');
      if (offerBtn) {
        offerBtn.addEventListener('click', () => {
          const reason = ($('inlineOfferReason') ? $('inlineOfferReason').value.trim() : '');
          execOfferShift({
            id: shiftObj.id,
            setor_id: shiftObj.setor_id,
            data: shiftObj.data,
            slot: shiftObj.slot,
            motivo: reason
          }, offerBtn);
        });
      }
      openModal('shiftModal');
      return;
    }

    // MODO COORDENADOR
    const editing = Boolean(shiftObj);
    $('shiftId').value = editing ? (shiftObj.id || '') : '';
    $('shiftRegraFixaId').value = editing ? (shiftObj.regra_fixa_id || '') : '';
    $('shiftModalTitle').textContent = editing ? 'Ajustar Plantão Pontual' : 'Novo Plantão Pontual';
    $('shiftReadonlyDetails').classList.add('hidden');
    $('shiftEditFields').classList.remove('hidden');

    const summaryEl = $('shiftCoordInteractionSummary');
    if (editing && (shiftObj.status === 'OFFERED' || isTrue(shiftObj.interagido))) {
      summaryEl.className = shiftObj.status === 'OFFERED' ? 'offer-info-box' : 'interaction-box';
      summaryEl.innerHTML = shiftObj.status === 'OFFERED'
        ? '<strong>Oferta ativa:</strong> ' + esc(shiftObj.ofertado_por_nome || shiftObj.medico_nome) + (shiftObj.oferta_motivo ? ' — "' + esc(shiftObj.oferta_motivo) + '"' : '')
        : '<strong>⇄ Interação registrada:</strong> ' + esc(shiftObj.ofertado_por_nome || shiftObj.titular_original_nome || '—') + ' → ' + esc(shiftObj.aceito_por_nome || shiftObj.medico_nome) + (shiftObj.aceito_em ? ' (' + esc(fmtDateTimeBR(shiftObj.aceito_em)) + ')' : '');
      summaryEl.classList.remove('hidden');
    } else {
      summaryEl.classList.add('hidden');
    }

    const secs = state.sectors.filter(s => isTrue(s.ativo) || (editing && s.id === shiftObj.setor_id));
    $('shiftSector').innerHTML = secs.map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>').join('');
    const defSec = editing ? shiftObj.setor_id : (presetSector || (state.scheduleSectorFilter !== 'ALL' ? state.scheduleSectorFilter : (secs[0] ? secs[0].id : '')));
    $('shiftSector').value = defSec;
    $('shiftDate').value = editing ? shiftObj.data : (presetDate || today);
    $('shiftSlot').value = editing ? (shiftObj.slot || '07:00') : (presetSlot || '07:00');
    populateDoctorSelect($('shiftDoctor'), defSec, editing ? shiftObj.crm_key : '', true);
    $('shiftStatus').value = editing ? shiftObj.status : 'SCHEDULED';
    $('shiftObs').value = editing ? (shiftObj.observacoes || '') : '';

    const canDeletePhysical = editing && shiftObj.id && String(shiftObj.id).indexOf('FIX|') !== 0;
    $('shiftModalFooter').innerHTML =
      (canDeletePhysical ? '<button type="button" class="btn btn-danger-soft" style="margin-right:auto;" id="btnDeleteShiftInModal">Excluir exceção</button>' : '') +
      '<button type="button" class="btn btn-secondary" data-close-modal="shiftModal">Cancelar</button>' +
      '<button type="submit" class="btn btn-primary" id="btnSubmitShift">Salvar ajuste</button>';

    const delBtn = $('btnDeleteShiftInModal');
    if (delBtn) delBtn.addEventListener('click', () => confirmDeleteShift(shiftObj.id));
    openModal('shiftModal');
  }

  /* --- Modal: Ofertar Meu Plantão (Mês -> Dia -> Período) --- */
  async function openQuickOfferModal() {
    const curMonth = currentMonthKeyLocal();
    const initialMonth = state.monthKey >= curMonth ? state.monthKey : curMonth;
    const months = buildMonthOptions(0, 11, initialMonth);

    $('offerQuickMonth').innerHTML = months.map(m =>
      '<option value="' + m + '"' + (m === initialMonth ? ' selected' : '') + '>' + esc(fmtMonthLabel(m)) + '</option>'
    ).join('');
    $('offerQuickReason').value = '';
    openModal('offerQuickModal');
    await loadQuickOfferMonth(initialMonth);
  }

  async function loadQuickOfferMonth(monthKey) {
    const daySel = $('offerQuickDay');
    const slotSel = $('offerQuickSlot');
    const hint = $('offerQuickEmptyHint');
    const submitBtn = $('btnSubmitQuickOffer');

    daySel.innerHTML = '<option value="">Carregando dias...</option>';
    slotSel.innerHTML = '<option value="">—</option>';
    daySel.disabled = true;
    slotSel.disabled = true;
    submitBtn.disabled = true;
    hint.classList.add('hidden');

    try {
      const res = await callServer('apiGetMyOfferableShifts', state.token, monthKey);
      const list = Array.isArray(res.shifts) ? res.shifts : [];
      state.quickOfferShifts = list;

      if (!list.length) {
        daySel.innerHTML = '<option value="">Sem plantões</option>';
        slotSel.innerHTML = '<option value="">—</option>';
        hint.classList.remove('hidden');
        return;
      }

      const uniqueDates = [];
      list.forEach(s => { if (uniqueDates.indexOf(s.data) === -1) uniqueDates.push(s.data); });

      daySel.innerHTML = uniqueDates.map(d =>
        '<option value="' + d + '">' + esc(fmtDateWithDowBR(d)) + '</option>'
      ).join('');
      daySel.disabled = false;
      populateQuickOfferSlots();
    } catch (err) {
      daySel.innerHTML = '<option value="">Erro ao carregar</option>';
      handleServerError(err);
    }
  }

  function populateQuickOfferSlots() {
    const chosenDate = $('offerQuickDay').value;
    const slotSel = $('offerQuickSlot');
    const submitBtn = $('btnSubmitQuickOffer');
    const matches = state.quickOfferShifts.filter(s => s.data === chosenDate);

    if (!matches.length) {
      slotSel.innerHTML = '<option value="">—</option>';
      slotSel.disabled = true;
      submitBtn.disabled = true;
      return;
    }

    const multiSector = isEffectiveCoord();
    slotSel.innerHTML = matches.map(s => {
      const sec = multiSector ? getSector(s.setor_id) : null;
      const suffix = sec ? ' · ' + sec.nome_curto : '';
      return '<option value="' + esc(s.id) + '" data-sector="' + esc(s.setor_id) + '" data-date="' + esc(s.data) + '" data-slot="' + esc(s.slot) + '">' +
        esc(slotLabel(s.slot) + suffix) +
      '</option>';
    }).join('');
    slotSel.disabled = false;
    submitBtn.disabled = false;
  }

  /* --- Modal: Exportar / Imprimir por Mês --- */
  function openExportModal() {
    closeActionMenus();
    const months = buildMonthOptions(-3, 12, state.monthKey);
    $('exportMonthSelect').innerHTML = months.map(m =>
      '<option value="' + m + '"' + (m === state.monthKey ? ' selected' : '') + '>' + esc(fmtMonthLabel(m)) + '</option>'
    ).join('');

    const coord = isEffectiveCoord();
    const secGroup = $('exportSectorGroup');
    secGroup.classList.toggle('hidden', !coord);
    if (coord) {
      const secs = activeVisibleSectors();
      const defSec = (state.scheduleSectorFilter && state.scheduleSectorFilter !== 'ALL')
        ? state.scheduleSectorFilter
        : (secs[0] ? secs[0].id : 'ALL');
      $('exportSectorSelect').innerHTML =
        secs.map(s => '<option value="' + esc(s.id) + '"' + (s.id === defSec ? ' selected' : '') + '>' + esc(s.nome) + '</option>').join('') +
        '<option value="ALL"' + (defSec === 'ALL' ? ' selected' : '') + '>Todos os setores (CSV / .ICS)</option>';
    }
    openModal('exportModal');
  }

  /* --- Modal: Escala Fixa --- */
  function setFxOccMode(mode) {
    state.fxOccMode = mode === 'SPECIFIC' ? 'SPECIFIC' : 'ALL';
    document.querySelectorAll('[data-fx-occ-mode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.fxOccMode === state.fxOccMode);
    });
    $('fxOccSpecificWrap').classList.toggle('hidden', state.fxOccMode !== 'SPECIFIC');
    updateFixedRulePreview();
  }

  function getSelectedFxOccurrences() {
    if (state.fxOccMode === 'ALL') return 'ALL';
    const checked = Array.from(document.querySelectorAll('input[name="fxOcc"]:checked')).map(el => el.value);
    return checked.length ? checked.join(',') : 'ALL';
  }

  function updateFixedRulePreview() {
    const dow = $('fxDayOfWeek').value;
    const slot = $('fxSlot').value;
    const occ = state.fxOccMode === 'ALL'
      ? 'ALL'
      : (Array.from(document.querySelectorAll('input[name="fxOcc"]:checked')).map(el => el.value).join(',') || '—');
    $('fxRecurrencePreviewText').textContent = occ === '—'
      ? 'Selecione ao menos uma ocorrência (1ª a 5ª semana).'
      : fmtRuleRecurrenceText(dow, occ, slot);
  }

  function openFixedRuleModal(rule) {
    const editing = Boolean(rule);
    $('fixedRuleModalTitle').textContent = editing ? 'Editar Regra de Escala Fixa' : 'Nova Regra de Escala Fixa';
    $('fxRuleId').value = editing ? rule.id : '';

    const secs = state.sectors.filter(s => isTrue(s.ativo) || (editing && s.id === rule.setor_id));
    $('fxSector').innerHTML = secs.map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>').join('');
    const defSec = editing ? rule.setor_id : (state.fixedSectorFilter !== 'ALL' ? state.fixedSectorFilter : (secs[0] ? secs[0].id : ''));
    $('fxSector').value = defSec;
    populateDoctorSelect($('fxDoctor'), defSec, editing ? rule.crm_key : '', false);

    $('fxDayOfWeek').value = editing ? String(rule.dia_semana) : '1';
    $('fxSlot').value = editing ? (rule.slot || '07:00') : '07:00';
    $('fxStart').value = editing ? (rule.vigencia_inicio || '') : '';
    $('fxEnd').value = editing ? (rule.vigencia_fim || '') : '';
    $('fxObs').value = editing ? (rule.observacoes || '') : '';
    $('fxActive').checked = editing ? isTrue(rule.ativo) : true;

    const occRaw = editing ? String(rule.ocorrencias || 'ALL').toUpperCase() : 'ALL';
    const occNums = occRaw === 'ALL' ? [] : occRaw.split(',');
    document.querySelectorAll('input[name="fxOcc"]').forEach(cb => {
      cb.checked = occNums.indexOf(cb.value) !== -1;
    });
    setFxOccMode(occRaw === 'ALL' ? 'ALL' : 'SPECIFIC');

    $('btnDeleteFixedRuleInModal').classList.toggle('hidden', !editing);
    openModal('fixedRuleModal');
  }

  function openNoticeModal() {
    $('noticeForm').reset();
    $('noticeSector').innerHTML =
      '<option value="ALL">Todos os setores</option>' +
      activeVisibleSectors().map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>').join('');
    openModal('noticeModal');
  }

  function openSectorModal(sector) {
    const editing = Boolean(sector);
    $('sectorModalTitle').textContent = editing ? 'Editar Setor' : 'Novo Setor';
    $('secId').value = editing ? sector.id : '';
    $('secId').readOnly = editing;
    $('secOrder').value = editing ? (sector.ordem || '1') : String(state.sectors.length + 1);
    $('secName').value = editing ? sector.nome : '';
    $('secShortName').value = editing ? sector.nome_curto : '';
    $('secSpecialty').value = editing ? sector.especialidade : '';
    $('secColor').value = editing ? safeHex(sector.cor_hex) : '#2563EB';
    $('secIcon').value = editing ? (sector.icone || 'stethoscope') : 'stethoscope';
    $('secShifts').value = editing ? (sector.turnos_padrao || '07:00-13:00;13:00-19:00;19:00-07:00') : '07:00-13:00;13:00-19:00;19:00-07:00';
    $('secActive').checked = editing ? isTrue(sector.ativo) : true;
    openModal('sectorModal');
  }

  function openUserModal(user) {
    $('usrCrmKey').value = user.crm_key;
    $('usrDisplayName').textContent = user.nome_completo;
    $('usrDisplayCrm').textContent = fmtCrm(user.crm_key) + ' · ' + (user.display_name || '');
    $('usrStatus').value = user.status;
    $('usrRole').value = user.perfil;
    $('usrSector').innerHTML = state.sectors.map(s => '<option value="' + esc(s.id) + '">' + esc(s.nome) + '</option>').join('');
    $('usrSector').value = user.setor_id;
    $('usrObs').value = user.observacoes || '';
    $('usrNewPass').value = '';

    const delBtn = $('btnDeleteUserInModal');
    if (delBtn) {
      delBtn.classList.toggle('hidden', Boolean(state.user && user.crm_key === state.user.crm_key));
    }
    openModal('userModal');
  }

  /* ========================================================================
     12. Ações no Backend
     ======================================================================== */

  async function execOfferShift(payload, triggerBtn) {
    setBtnBusy(triggerBtn, true, 'Ofertando...');
    setSyncing(true, 'Publicando oferta...');
    try {
      const res = await callServer('apiOfferShift', state.token, payload);
      closeModal('shiftModal');
      closeModal('offerQuickModal');
      showToast(res.message || 'Plantão ofertado com sucesso!', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(triggerBtn, false);
      setSyncing(false);
    }
  }

  function confirmCancelOffer(shiftId) {
    openConfirm({
      title: 'Retirar oferta',
      message: 'Deseja retirar este plantão da lista de ofertas? Ele continuará normalmente no seu nome.',
      okText: 'Retirar oferta',
      okClass: 'btn-secondary',
      onConfirm: async () => {
        setSyncing(true, 'Retirando oferta...');
        try {
          const res = await callServer('apiCancelOffer', state.token, shiftId);
          closeModal('shiftModal');
          showToast(res.message || 'Oferta retirada.', 'info');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  function confirmAcceptOffer(shiftId) {
    const o = findShiftByIdOrKey(shiftId);
    const details = o
      ? fmtDateBR(o.data) + ' (' + slotLabel(o.slot) + '), ofertado por ' + (o.ofertado_por_nome || o.medico_nome)
      : 'este plantão ofertado';
    openConfirm({
      title: 'Aceitar plantão ofertado',
      message: 'Confirmar que você (' + fmtCrm(state.user.crm_key) + ') assumirá o plantão de ' + details + '? O seu nome entrará imediatamente na escala com sinalização de interação.',
      okText: 'Confirmar e aceitar',
      okClass: 'btn-warning',
      onConfirm: async () => {
        setSyncing(true, 'Confirmando aceite...');
        try {
          const res = await callServer('apiAcceptOffer', state.token, shiftId);
          closeModal('shiftModal');
          showToast(res.message || 'Plantão aceito com sucesso!', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  function confirmClaimOpenShift(shiftId) {
    const s = findShiftByIdOrKey(shiftId);
    if (!s) return;
    openConfirm({
      title: 'Assumir vaga aberta',
      message: 'Confirmar que você assumirá a vaga de ' + fmtDateBR(s.data) + ' (' + slotLabel(s.slot) + ')?',
      okText: 'Assumir vaga',
      okClass: 'btn-primary',
      onConfirm: async () => {
        setSyncing(true, 'Reservando vaga...');
        try {
          await callServer('apiClaimOpenShift', state.token, shiftId);
          closeModal('shiftModal');
          showToast('Vaga assumida com sucesso!', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  async function handleQuickOfferSubmit(ev) {
    ev.preventDefault();
    const sel = $('offerQuickSlot');
    const opt = sel.selectedOptions[0];
    if (!opt || !opt.value) {
      showToast('Selecione um mês, dia e período válidos.', 'warning');
      return;
    }
    await execOfferShift({
      id: opt.value,
      setor_id: opt.dataset.sector,
      data: opt.dataset.date,
      slot: opt.dataset.slot,
      motivo: $('offerQuickReason').value.trim()
    }, $('btnSubmitQuickOffer'));
  }

  async function handleShiftSubmit(ev) {
    ev.preventDefault();
    if (!isEffectiveCoord()) return;
    const btn = $('btnSubmitShift');
    const crmKey = $('shiftDoctor').value;
    let status = $('shiftStatus').value;
    if (!crmKey && (status === 'SCHEDULED' || status === 'OFFERED')) status = 'OPEN';
    if (crmKey && status === 'OPEN') status = 'SCHEDULED';

    setBtnBusy(btn, true, 'Salvando...');
    try {
      await callServer('apiSaveShift', state.token, {
        id: $('shiftId').value || undefined,
        regra_fixa_id: $('shiftRegraFixaId').value || '',
        setor_id: $('shiftSector').value,
        data: $('shiftDate').value,
        slot: $('shiftSlot').value,
        crm_key: crmKey,
        status: status,
        observacoes: $('shiftObs').value.trim()
      });
      closeModal('shiftModal');
      showToast('Plantão atualizado com sucesso.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  function confirmDeleteShift(shiftId) {
    openConfirm({
      title: 'Excluir exceção pontual',
      message: 'Ao excluir este registro pontual, o horário voltará a seguir automaticamente a Escala Fixa (se houver regra para este dia).',
      okText: 'Excluir',
      okClass: 'btn-danger',
      onConfirm: async () => {
        setSyncing(true, 'Excluindo...');
        try {
          await callServer('apiDeleteShift', state.token, shiftId);
          closeModal('shiftModal');
          showToast('Exceção removida.', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  async function handleFixedRuleSubmit(ev) {
    ev.preventDefault();
    if (state.fxOccMode === 'SPECIFIC') {
      const anyChecked = document.querySelectorAll('input[name="fxOcc"]:checked').length > 0;
      if (!anyChecked) {
        showToast('Selecione ao menos uma ocorrência (1ª a 5ª semana).', 'warning');
        return;
      }
    }
    const btn = $('btnSubmitFixedRule');
    setBtnBusy(btn, true, 'Salvando...');
    try {
      await callServer('apiSaveFixedRule', state.token, {
        id: $('fxRuleId').value || undefined,
        setor_id: $('fxSector').value,
        crm_key: $('fxDoctor').value,
        dia_semana: Number($('fxDayOfWeek').value),
        ocorrencias: getSelectedFxOccurrences(),
        slot: $('fxSlot').value,
        vigencia_inicio: $('fxStart').value,
        vigencia_fim: $('fxEnd').value,
        observacoes: $('fxObs').value.trim(),
        ativo: $('fxActive').checked
      });
      closeModal('fixedRuleModal');
      showToast('Escala fixa atualizada para todos os meses!', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  function confirmDeleteFixedRule(ruleId) {
    openConfirm({
      title: 'Excluir regra da Escala Fixa',
      message: 'Esta regra deixará de preencher os próximos meses automaticamente. Exceções e ofertas já registradas permanecem preservadas.',
      okText: 'Excluir regra',
      okClass: 'btn-danger',
      onConfirm: async () => {
        setSyncing(true, 'Excluindo regra...');
        try {
          await callServer('apiDeleteFixedRule', state.token, ruleId);
          closeModal('fixedRuleModal');
          showToast('Regra removida da Escala Fixa.', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  async function handleConfirmClearAudit() {
    const mode = $('clearAuditMode').value;
    const btn = $('btnConfirmClearAudit');
    setBtnBusy(btn, true, 'Limpando...');
    try {
      const res = await callServer('apiClearAudit', state.token, mode);
      closeModal('clearAuditModal');
      showToast(res.message || 'Auditoria limpa.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleLogSubmit(ev) {
    ev.preventDefault();
    const btn = $('btnSaveLog');
    setBtnBusy(btn, true, 'Gravando...');
    try {
      await callServer('apiSaveShiftLog', state.token, {
        setor_id: $('logSector').value,
        crm_key: $('logDoctor').value,
        plantao_id: $('logShiftId').value,
        data: $('logDate').value,
        checkin_em: $('logCheckin').value,
        checkout_em: $('logCheckout').value,
        qtd_exames: $('logExamCount').value,
        ocorrencias: $('logNotes').value.trim()
      });
      $('logNotes').value = '';
      $('logExamCount').value = '0';
      showToast('Registro de plantão gravado.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleNoticeSubmit(ev) {
    ev.preventDefault();
    const btn = $('btnSubmitNotice');
    setBtnBusy(btn, true, 'Publicando...');
    try {
      await callServer('apiSaveNotice', state.token, {
        titulo: $('noticeTitle').value.trim(),
        setor_id: $('noticeSector').value,
        prioridade: $('noticePriority').value,
        conteudo: $('noticeBody').value.trim(),
        fixado: $('noticePinned').checked
      });
      closeModal('noticeModal');
      showToast('Aviso publicado no mural.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleSectorSubmit(ev) {
    ev.preventDefault();
    const btn = $('btnSubmitSector');
    setBtnBusy(btn, true, 'Salvando...');
    try {
      await callServer('apiSaveSector', state.token, {
        id: $('secId').value.trim().toUpperCase(),
        ordem: $('secOrder').value,
        nome: $('secName').value.trim(),
        nome_curto: $('secShortName').value.trim(),
        especialidade: $('secSpecialty').value.trim(),
        cor_hex: $('secColor').value,
        icone: $('secIcon').value.trim(),
        turnos_padrao: $('secShifts').value.trim(),
        ativo: $('secActive').checked
      });
      closeModal('sectorModal');
      showToast('Setor salvo com sucesso.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handleUserSubmit(ev) {
    ev.preventDefault();
    const btn = $('btnSubmitUser');
    const payload = {
      crm_key: $('usrCrmKey').value,
      status: $('usrStatus').value,
      perfil: $('usrRole').value,
      setor_id: $('usrSector').value,
      observacoes: $('usrObs').value.trim()
    };
    if ($('usrNewPass').value) payload.nova_senha = $('usrNewPass').value;

    setBtnBusy(btn, true, 'Salvando...');
    try {
      await callServer('apiManageUser', state.token, payload);
      closeModal('userModal');
      showToast('Cadastro atualizado.', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  function confirmDeleteUser(crmKey) {
    const u = state.users.find(x => x.crm_key === crmKey);
    const label = u ? (u.nome_completo + ' (' + fmtCrm(u.crm_key) + ')') : fmtCrm(crmKey);
    openConfirm({
      title: 'Excluir cadastro do médico',
      message: 'Deseja excluir permanentemente o cadastro de ' + label + '? As regras desse médico na Escala Fixa serão removidas e seus plantões futuros ficarão como Vaga aberta (o histórico passado é preservado).',
      okText: 'Excluir permanentemente',
      okClass: 'btn-danger',
      onConfirm: async () => {
        setSyncing(true, 'Excluindo cadastro...');
        try {
          const res = await callServer('apiDeleteUser', state.token, crmKey);
          closeModal('userModal');
          showToast(res.message || 'Cadastro excluído.', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) {
          handleServerError(err);
        } finally {
          setSyncing(false);
        }
      }
    });
  }

  async function handleSettingsSubmit(ev) {
    ev.preventDefault();
    const btn = $('btnSaveSettings');
    setBtnBusy(btn, true, 'Salvando...');
    try {
      await callServer('apiUpdateConfig', state.token, {
        app_name: $('cfgAppName').value.trim(),
        hospital_nome: $('cfgHospitalName').value.trim(),
        link_amigavel: $('cfgFriendlyLink').value.trim(),
        sessao_ttl_segundos: $('cfgSessionTtl').value,
        aviso_lgpd: $('cfgLgpdNotice').value.trim(),
        exigir_aprovacao_cadastro: $('cfgRequireApproval').checked ? 'TRUE' : 'FALSE',
        notif_email_ativo: $('cfgNotifActive').checked ? 'TRUE' : 'FALSE',
        notif_email_coordenador: $('cfgNotifCoordEmail').value.trim(),
        notif_novo_cadastro: $('cfgNotifNewUser').checked ? 'TRUE' : 'FALSE',
        notif_oferta_setor: $('cfgNotifOfferSector').checked ? 'TRUE' : 'FALSE',
        notif_aceite_oferta: $('cfgNotifOfferAccept').checked ? 'TRUE' : 'FALSE',
        notif_nf_liberada: ($('cfgNotifNfReleased') && $('cfgNotifNfReleased').checked) ? 'TRUE' : 'FALSE',
        phys_show_chart_dist: ($('cfgPhysShowChartDist') && $('cfgPhysShowChartDist').checked) ? 'TRUE' : 'FALSE',
        phys_show_chart_equity: ($('cfgPhysShowChartEquity') && $('cfgPhysShowChartEquity').checked) ? 'TRUE' : 'FALSE',
        phys_show_comm_team: ($('cfgPhysShowCommTeam') && $('cfgPhysShowCommTeam').checked) ? 'TRUE' : 'FALSE'
      });
      showToast('Configurações e notificações atualizadas!', 'success');
      await loadBootstrap(state.monthKey);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function handlePasswordSubmit(ev) {
    ev.preventDefault();
    const nw = $('pwdNew').value;
    if (nw !== $('pwdConfirm').value) {
      showToast('A confirmação da nova senha não coincide.', 'warning');
      return;
    }
    const btn = $('btnSubmitPassword');
    setBtnBusy(btn, true, 'Atualizando...');
    try {
      const res = await callServer('apiChangePassword', state.token, {
        senha_atual: $('pwdCurrent').value,
        senha_nova: nw
      });
      $('passwordForm').reset();
      closeModal('passwordModal');
      showToast(res.message || 'Senha atualizada.', 'success');
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  /* ========================================================================
     13. Exportações por Mês (CSV, .ICS & PDF em 1 Única Página A4 Paisagem)
     ======================================================================== */

  function getExportParams() {
    const monthKey = $('exportMonthSelect').value || state.monthKey;
    const sectorId = isEffectiveCoord()
      ? ($('exportSectorSelect').value || state.scheduleSectorFilter || 'ALL')
      : effectiveSectorId();
    return { monthKey, sectorId };
  }

  async function runExportCsv() {
    const { monthKey, sectorId } = getExportParams();
    const btn = $('btnRunExportCsv');
    setBtnBusy(btn, true, 'Gerando CSV...');
    try {
      const res = await callServer('apiExportSectorCsv', state.token, sectorId, monthKey);
      downloadBlob(res.csvContent, res.filename, 'text/csv;charset=utf-8;');
      closeModal('exportModal');
      showToast('CSV de ' + fmtMonthLabel(monthKey) + ' exportado!', 'success');
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  function icsEscape(str) {
    return String(str || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  }

  async function runExportIcs() {
    const { monthKey, sectorId } = getExportParams();
    const btn = $('btnRunExportIcs');
    setBtnBusy(btn, true, 'Gerando .ICS...');
    try {
      const res = await callServer('apiGetMonthScheduleForExport', state.token, sectorId, monthKey);
      const shifts = (res.shifts || []).filter(s => s.status !== 'CANCELLED' && s.crm_key);
      if (!shifts.length) {
        showToast('Nenhum plantão escalado em ' + fmtMonthLabel(monthKey) + ' para exportar.', 'warning');
        return;
      }
      const lines = [
        'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PlantaoImagem//Escala Medica//PT-BR',
        'CALSCALE:GREGORIAN', 'X-WR-TIMEZONE:America/Sao_Paulo'
      ];
      shifts.forEach(s => {
        const sec = getSector(s.setor_id);
        const dStart = s.data.replace(/-/g, '');
        const ini = s.inicio.replace(':', '') + '00';
        const fim = s.fim.replace(':', '') + '00';
        const endDateStr = timeToMin(s.fim) <= timeToMin(s.inicio) ? addDays(s.data, 1) : s.data;
        const dEnd = endDateStr.replace(/-/g, '');
        const summary = (sec ? sec.nome_curto : s.setor_id) + ' - ' + shiftDisplayName(s);
        const desc = 'Médico: ' + s.medico_nome + ' (' + fmtCrm(s.crm_key) + ')' +
          (isTrue(s.interagido) ? ' | Interagido (ofertado por ' + (s.ofertado_por_nome || '') + ')' : '');
        lines.push(
          'BEGIN:VEVENT', 'UID:' + s.id + '@plantaoimagem',
          'DTSTART;TZID=America/Sao_Paulo:' + dStart + 'T' + ini,
          'DTEND;TZID=America/Sao_Paulo:' + dEnd + 'T' + fim,
          'SUMMARY:' + icsEscape(summary), 'DESCRIPTION:' + icsEscape(desc), 'END:VEVENT'
        );
      });
      lines.push('END:VCALENDAR');
      downloadBlob(lines.join('\r\n'), 'escala_' + sectorId.toLowerCase() + '_' + monthKey + '.ics', 'text/calendar;charset=utf-8;');
      closeModal('exportModal');
      showToast('Agenda .ICS de ' + fmtMonthLabel(monthKey) + ' gerada (' + shifts.length + ' evento(s)).', 'success');
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  async function runExportPdfOnePage() {
    const { monthKey, sectorId } = getExportParams();
    if (sectorId === 'ALL') {
      showToast('Selecione um setor específico para imprimir o calendário em 1 página.', 'warning');
      return;
    }

    const btn = $('btnRunExportPdf');
    setBtnBusy(btn, true, 'Preparando página...');
    try {
      const res = await callServer('apiGetMonthScheduleForExport', state.token, sectorId, monthKey);
      buildOnePagePrintSheet(monthKey, sectorId, res.shifts || []);
      closeModal('exportModal');
      setTimeout(() => window.print(), 100);
    } catch (err) {
      handleServerError(err);
    } finally {
      setBtnBusy(btn, false);
    }
  }

  function buildOnePagePrintSheet(monthKey, sectorId, shifts) {
    const area = $('printSheetArea');
    area.classList.remove('print-statement');

    const [year, month] = monthKey.split('-').map(Number);
    const first = new Date(year, month - 1, 1);
    const startOffset = first.getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const numWeeks = Math.ceil((startOffset + daysInMonth) / 7);
    const totalCells = numWeeks * 7;
    const startDate = new Date(year, month - 1, 1 - startOffset, 12, 0, 0);

    const byKey = {};
    (shifts || []).forEach(s => { byKey[s.data + '|' + s.slot] = s; });

    const sec = getSector(sectorId);
    const secColor = safeHex(sec ? sec.cor_hex : '#2563EB');
    const appName = state.config.app_name || 'PlantãoImagem';
    const hospName = state.config.hospital_nome || 'Diagnóstico por Imagem';
    const now = nowPartsSP();

    const cellsHtml = [];
    for (let i = 0; i < totalCells; i++) {
      const dt = new Date(startDate.getTime() + i * 86400000);
      const dStr = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
      const other = dt.getMonth() !== month - 1;
      const dow = dt.getDay();
      const isWeekend = dow === 0 || dow === 6;
      const nth = Math.floor((dt.getDate() - 1) / 7) + 1;

      if (other) {
        cellsHtml.push(
          '<div class="ps-cell ps-other"><div class="ps-day-head"><span>' + dt.getDate() + '</span></div></div>'
        );
        continue;
      }

      const slotsHtml = SLOT_ORDER.map(slotKey => {
        const s = byKey[dStr + '|' + slotKey] || null;
        let cls = 'ps-slot';
        let styleAttr = ' style="border-left-color:' + esc(secColor) + ';"';
        let name = '—';
        if (!s || !s.crm_key) {
          cls += ' ps-empty';
          styleAttr = '';
          name = (s && s.status === 'CANCELLED') ? 'CANCEL.' : '—';
        } else {
          name = shiftDisplayName(s);
          if (s.status === 'OFFERED') {
            cls += ' ps-offered';
            styleAttr = '';
            name += ' (OFERTA)';
          } else if (isTrue(s.interagido)) {
            cls += ' ps-interacted';
            styleAttr = '';
            name += ' ⇄';
          }
        }
        return '<div class="' + cls + '"' + styleAttr + '>' +
          '<span class="ps-time">' + slotKey + '</span>' +
          '<span class="ps-name">' + esc(name) + '</span>' +
        '</div>';
      }).join('');

      cellsHtml.push(
        '<div class="ps-cell' + (isWeekend ? ' ps-weekend' : '') + '">' +
          '<div class="ps-day-head">' +
            '<span>' + dt.getDate() + '</span>' +
            (nth === 5 ? '<span class="ps-fifth">5º</span>' : '') +
          '</div>' +
          '<div class="ps-slots">' + slotsHtml + '</div>' +
        '</div>'
      );
    }

    area.innerHTML =
      '<div class="ps-header" style="border-left-color:' + esc(secColor) + ';">' +
        '<div>' +
          '<div class="ps-title">' + esc(appName) + ' — Escala de ' + esc(fmtMonthLabel(monthKey)) + '</div>' +
          '<div class="ps-sub">' + esc(hospName) + ' · ' + esc(sec ? sec.nome : sectorId) + '</div>' +
        '</div>' +
        '<div class="ps-meta">' +
          '<div>07:00–13:00 (6h) · 13:00–19:00 (6h) · 19:00–07:00 (12h)</div>' +
          '<div>Emitido em ' + esc(fmtDateBR(now.date)) + ' às ' + esc(now.time) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="ps-legend">' +
        '<span><span class="ps-dot" style="background:' + esc(secColor) + ';"></span>Escalado</span>' +
        '<span><span class="ps-dot" style="background:#D97706;"></span>Ofertado</span>' +
        '<span><span class="ps-dot" style="background:#0D9488;"></span>Aceito / Interagido (⇄)</span>' +
        '<span style="color:#6D28D9;">5º = quinta ocorrência no mês</span>' +
      '</div>' +
      '<div class="ps-table-wrap">' +
        '<div class="ps-weekdays">' +
          '<div class="ps-weekday">Dom</div><div class="ps-weekday">Seg</div><div class="ps-weekday">Ter</div>' +
          '<div class="ps-weekday">Qua</div><div class="ps-weekday">Qui</div><div class="ps-weekday">Sex</div><div class="ps-weekday">Sáb</div>' +
        '</div>' +
        '<div class="ps-grid" style="--ps-weeks:' + numWeeks + ';">' + cellsHtml.join('') + '</div>' +
      '</div>';
  }

  async function handleCopyShareLink() {
    const val = $('shareLinkInput').value.trim();
    if (!val) return showToast('Configure e salve primeiro o link de acesso.', 'warning');
    try {
      await navigator.clipboard.writeText(val);
      showToast('Link copiado!', 'success');
    } catch (_) {
      $('shareLinkInput').select();
      document.execCommand('copy');
      showToast('Link copiado!', 'success');
    }
  }

  function handleDownloadQr() {
    const box = $('qrCodeContainer');
    const canvas = box.querySelector('canvas');
    const img = box.querySelector('img');
    const dataUrl = canvas ? canvas.toDataURL('image/png') : (img ? img.src : '');
    if (!dataUrl) return showToast('Gere o QR Code salvando um link válido.', 'warning');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = 'plantaoimagem-qrcode.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  /* ========================================================================
     14. Paleta de Comandos (Ctrl + K)
     ======================================================================== */

  function buildCmdkItems() {
    const items = [];
    const coord = isEffectiveCoord();
    const adminViews = ['fixed-schedule', 'finance-admin', 'logs', 'users', 'sectors', 'settings', 'audit'];
    const showComm = coord || isTrue((state.config || {}).phys_show_comm_team);
    Object.keys(VIEW_META).forEach(key => {
      if (!coord && adminViews.indexOf(key) !== -1) return;
      if (!showComm && (key === 'notices' || key === 'team')) return;
      items.push({ group: 'Navegação', label: VIEW_META[key].title, meta: VIEW_META[key].subtitle, icon: 'arrow-right', run: () => switchView(key) });
    });

    activeVisibleSectors().forEach(s => {
      items.push({
        group: 'Setores',
        label: 'Escala: ' + s.nome,
        meta: s.especialidade || s.id,
        icon: 'calendar-days',
        run: () => { state.scheduleSectorFilter = s.id; switchView('schedule'); }
      });
    });

    items.push({ group: 'Ações rápidas', label: 'Ofertar meu plantão (Mês/Dia/Período)', meta: 'Ofertas', icon: 'hand-helping', run: openQuickOfferModal });
    items.push({ group: 'Ações rápidas', label: 'Exportar / Imprimir escala (escolher mês)', meta: 'PDF · CSV · ICS', icon: 'printer', run: openExportModal });
    items.push({ group: 'Ações rápidas', label: 'Alternar tema claro / escuro', meta: 'Visual', icon: 'contrast', run: toggleTheme });
    if (coord) {
      items.push({ group: 'Ações rápidas', label: 'Nova regra de Escala Fixa', meta: 'Recorrência', icon: 'calendar-sync', run: () => openFixedRuleModal(null) });
      items.push({ group: 'Ações rápidas', label: 'Publicar novo aviso', meta: 'Mural', icon: 'megaphone', run: openNoticeModal });
    }

    scopedPeers().slice(0, 40).forEach(p => {
      items.push({
        group: 'Médicos',
        label: p.nome_completo + ' (' + (p.display_name || '') + ')',
        meta: fmtCrm(p.crm_key),
        icon: 'user',
        run: () => {
          state.shiftSearch = p.display_name || p.crm_key;
          $('shiftSearchInput').value = state.shiftSearch;
          switchView('schedule');
        }
      });
    });
    return items;
  }

  function openCmdk() {
    if (!state.user) return;
    $('cmdkBackdrop').classList.remove('hidden');
    $('cmdkInput').value = '';
    state.cmdkIndex = 0;
    renderCmdkResults('');
    setTimeout(() => $('cmdkInput').focus(), 20);
  }

  function closeCmdk() { $('cmdkBackdrop').classList.add('hidden'); }

  function renderCmdkResults(query) {
    const q = String(query || '').trim().toLowerCase();
    const all = buildCmdkItems();
    state.cmdkItems = q
      ? all.filter(it => (it.label + ' ' + it.meta + ' ' + it.group).toLowerCase().indexOf(q) !== -1)
      : all.slice(0, 14);
    state.cmdkIndex = Math.min(state.cmdkIndex, Math.max(0, state.cmdkItems.length - 1));

    const wrap = $('cmdkResults');
    if (!state.cmdkItems.length) {
      wrap.innerHTML = '<div class="text-sm muted text-center" style="padding:24px;">Nenhum resultado encontrado.</div>';
      return;
    }

    let lastGroup = '';
    const html = [];
    state.cmdkItems.forEach((it, idx) => {
      if (it.group !== lastGroup) {
        lastGroup = it.group;
        html.push('<div class="cmdk-group-title">' + esc(it.group) + '</div>');
      }
      html.push(
        '<button type="button" class="cmdk-item' + (idx === state.cmdkIndex ? ' active' : '') + '" data-cmdk-idx="' + idx + '">' +
          '<span class="cmdk-item-left"><i data-lucide="' + esc(it.icon) + '" style="width:16px;height:16px;"></i><span>' + esc(it.label) + '</span></span>' +
          '<span class="text-xs muted">' + esc(it.meta) + '</span>' +
        '</button>'
      );
    });
    wrap.innerHTML = html.join('');
    refreshIcons();
  }

  /* ========================================================================
     15. Bindings e Delegação Global de Eventos
     ======================================================================== */

  function bindEvents() {
    // Tema & Autenticação
    $('authThemeBtn').addEventListener('click', toggleTheme);
    $('themeToggleBtn').addEventListener('click', toggleTheme);
    document.querySelectorAll('[data-auth-tab]').forEach(btn => btn.addEventListener('click', () => switchAuthTab(btn.dataset.authTab)));
    $('loginForm').addEventListener('submit', handleLoginSubmit);
    $('registerForm').addEventListener('submit', handleRegisterSubmit);

    // Sidebar (funciona tanto no Desktop quanto no Mobile)
    $('menuToggleBtn').addEventListener('click', toggleSidebar);
    $('mobileMenuNavBtn').addEventListener('click', openMobileDrawer);
    $('sidebarCloseBtn').addEventListener('click', handleSidebarCloseBtn);
    $('sidebarOverlay').addEventListener('click', closeMobileDrawer);
    $('sideLogoutBtn').addEventListener('click', handleLogout);
    $('sidePasswordBtn').addEventListener('click', () => { $('passwordForm').reset(); openModal('passwordModal'); });

    document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.view)));
    document.querySelectorAll('[data-goto-view]').forEach(btn => btn.addEventListener('click', () => switchView(btn.dataset.gotoView)));

    $('sidebarSectorsList').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-nav-sector]');
      if (!btn) return;
      state.scheduleSectorFilter = btn.dataset.navSector;
      switchView('schedule');
    });

    // Mês e Refresh
    $('prevMonthBtn').addEventListener('click', () => changeMonth(-1));
    $('nextMonthBtn').addEventListener('click', () => changeMonth(1));
    $('refreshBtn').addEventListener('click', async () => {
      try { await loadBootstrap(state.monthKey); showToast('Escala atualizada.', 'success'); }
      catch (err) { handleServerError(err); }
    });

    // Pré-visualização como plantonista
    $('btnStartPreview').addEventListener('click', () => {
      const sid = $('previewSectorSelect').value;
      if (!sid) return;
      state.previewSectorId = sid;
      state.scheduleSectorFilter = sid;
      state.offersSectorFilter = sid;
      state.teamSectorFilter = sid;
      switchView('schedule');
      showToast('Pré-visualizando como plantonista do setor.', 'info');
    });
    $('exitPreviewBtn').addEventListener('click', () => {
      state.previewSectorId = null;
      state.offersSectorFilter = 'ALL';
      state.teamSectorFilter = 'ALL';
      ensureDefaultScheduleSector();
      switchView('overview');
      showToast('Visão de Coordenador restaurada.', 'success');
    });

    // Menu suspenso dinâmico da Escala
    $('scheduleActionMenuBtn').addEventListener('click', ev => {
      ev.stopPropagation();
      const panel = $('scheduleActionMenuPanel');
      const open = panel.classList.contains('hidden');
      panel.classList.toggle('hidden', !open);
      $('scheduleActionMenuBtn').setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', ev => {
      if (!ev.target.closest('#scheduleActionMenu')) closeActionMenus();
    });

    // Ações da Escala & Exportação com seleção de mês
    $('btnQuickOfferShift').addEventListener('click', openQuickOfferModal);
    $('btnOfferFromOffersView').addEventListener('click', openQuickOfferModal);
    $('btnGotoFixedFromSched').addEventListener('click', () => switchView('fixed-schedule'));
    $('menuNewShiftBtn').addEventListener('click', () => { closeActionMenus(); openShiftModal(null, null, '07:00', state.scheduleSectorFilter); });
    $('btnExportCsv').addEventListener('click', openExportModal);
    $('btnExportIcs').addEventListener('click', openExportModal);
    $('btnPrintSchedule').addEventListener('click', openExportModal);

    // Botões dentro do Modal de Exportação
    $('btnRunExportPdf').addEventListener('click', runExportPdfOnePage);
    $('btnRunExportCsv').addEventListener('click', runExportCsv);
    $('btnRunExportIcs').addEventListener('click', runExportIcs);

    // Encadeamento do Modal "Ofertar Meu Plantão" (Mês -> Dia -> Período)
    $('offerQuickMonth').addEventListener('change', ev => loadQuickOfferMonth(ev.target.value));
    $('offerQuickDay').addEventListener('change', populateQuickOfferSlots);

    // Limpar Auditoria
    $('btnClearAudit').addEventListener('click', () => openModal('clearAuditModal'));
    $('btnConfirmClearAudit').addEventListener('click', handleConfirmClearAudit);

    // Outros botões de criação / exclusão
    $('btnNewFixedRule').addEventListener('click', () => openFixedRuleModal(null));
    $('btnDeleteFixedRuleInModal').addEventListener('click', () => {
      const id = $('fxRuleId').value;
      if (id) confirmDeleteFixedRule(id);
    });
    if ($('btnDeleteUserInModal')) {
      $('btnDeleteUserInModal').addEventListener('click', () => {
        const crm = $('usrCrmKey').value;
        if (crm) confirmDeleteUser(crm);
      });
    }
    $('btnNewNotice').addEventListener('click', openNoticeModal);
    $('btnNewSector').addEventListener('click', () => openSectorModal(null));

    // Filtros da Escala
    document.querySelectorAll('[data-cal-mode]').forEach(btn => {
      btn.addEventListener('click', () => { state.calMode = btn.dataset.calMode; renderSchedule(); refreshIcons(); });
    });
    $('shiftSearchInput').addEventListener('input', ev => { state.shiftSearch = ev.target.value; renderSchedule(); refreshIcons(); });
    $('shiftStatusFilter').addEventListener('change', ev => { state.shiftStatus = ev.target.value; renderSchedule(); refreshIcons(); });
    $('shiftMineOnlyBtn').addEventListener('click', () => { state.shiftMineOnly = !state.shiftMineOnly; renderSchedule(); refreshIcons(); });

    $('scheduleSectorTabs').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-sched-sector]');
      if (!btn) return;
      state.scheduleSectorFilter = btn.dataset.schedSector;
      syncChrome();
      renderSchedule();
      refreshIcons();
    });

    // Filtros de Ofertas, Escala Fixa, Avisos, Equipe, Usuários, Auditoria
    $('offersSectorTabs').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-offers-sector]');
      if (!btn) return;
      state.offersSectorFilter = btn.dataset.offersSector;
      renderOffersView();
      refreshIcons();
    });
    $('offersTabSeg').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-offers-tab]');
      if (!btn) return;
      state.offersTab = btn.dataset.offersTab;
      renderOffersView();
      refreshIcons();
    });

    $('fixedSectorTabs').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-fixed-sector]');
      if (!btn) return;
      state.fixedSectorFilter = btn.dataset.fixedSector;
      renderFixedScheduleView();
      refreshIcons();
    });
    $('fixedDayFilter').addEventListener('change', ev => { state.fixedDayFilter = ev.target.value; renderFixedScheduleView(); refreshIcons(); });
    $('fixedSlotFilter').addEventListener('change', ev => { state.fixedSlotFilter = ev.target.value; renderFixedScheduleView(); refreshIcons(); });

    $('noticeFilterSeg').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-notice-filter]');
      if (!btn) return;
      state.noticeFilter = btn.dataset.noticeFilter;
      renderNotices();
      refreshIcons();
    });
    $('teamSectorTabs').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-team-sector]');
      if (!btn) return;
      state.teamSectorFilter = btn.dataset.teamSector;
      renderTeam();
      refreshIcons();
    });
    $('teamSearchInput').addEventListener('input', ev => { state.teamSearch = ev.target.value; renderTeam(); refreshIcons(); });
    $('userStatusFilter').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-user-filter]');
      if (!btn) return;
      state.userFilter = btn.dataset.userFilter;
      renderUsers();
      refreshIcons();
    });
    $('usersSearchInput').addEventListener('input', ev => { state.userSearch = ev.target.value; renderUsers(); refreshIcons(); });
    $('auditSearchInput').addEventListener('input', ev => { state.auditSearch = ev.target.value; renderAudit(); });

    // Dinâmica interna dos modais
    $('shiftSector').addEventListener('change', ev => populateDoctorSelect($('shiftDoctor'), ev.target.value, '', true));
    $('shiftDoctor').addEventListener('change', ev => {
      if (!ev.target.value && $('shiftStatus').value === 'SCHEDULED') $('shiftStatus').value = 'OPEN';
      else if (ev.target.value && $('shiftStatus').value === 'OPEN') $('shiftStatus').value = 'SCHEDULED';
    });

    $('fxSector').addEventListener('change', ev => populateDoctorSelect($('fxDoctor'), ev.target.value, '', false));
    $('fxDayOfWeek').addEventListener('change', updateFixedRulePreview);
    $('fxSlot').addEventListener('change', updateFixedRulePreview);
    document.querySelectorAll('[data-fx-occ-mode]').forEach(btn => {
      btn.addEventListener('click', () => setFxOccMode(btn.dataset.fxOccMode));
    });
    document.querySelectorAll('input[name="fxOcc"]').forEach(cb => cb.addEventListener('change', updateFixedRulePreview));

    $('logDate').addEventListener('change', populateLogDoctorsAndShifts);
    $('logSector').addEventListener('change', populateLogDoctorsAndShifts);
    $('logShiftId').addEventListener('change', ev => {
      const opt = ev.target.selectedOptions[0];
      if (!opt || !opt.value) return;
      if (opt.dataset.crm) $('logDoctor').value = opt.dataset.crm;
      if (!$('logCheckin').value) $('logCheckin').value = opt.dataset.ini || '';
      if (!$('logCheckout').value) $('logCheckout').value = opt.dataset.fim || '';
    });

    // Submits
    $('shiftForm').addEventListener('submit', handleShiftSubmit);
    $('offerQuickForm').addEventListener('submit', handleQuickOfferSubmit);
    $('fixedRuleForm').addEventListener('submit', handleFixedRuleSubmit);
    $('shiftLogForm').addEventListener('submit', handleLogSubmit);
    $('noticeForm').addEventListener('submit', handleNoticeSubmit);
    $('sectorForm').addEventListener('submit', handleSectorSubmit);
    $('userForm').addEventListener('submit', handleUserSubmit);
    $('settingsForm').addEventListener('submit', handleSettingsSubmit);
    $('passwordForm').addEventListener('submit', handlePasswordSubmit);

    // QR Code / Link
    $('btnCopyShareLink').addEventListener('click', handleCopyShareLink);
    $('btnDownloadQr').addEventListener('click', handleDownloadQr);

    // Fechar modais ao clicar no fundo escuro
    document.querySelectorAll('.modal-backdrop').forEach(bd => {
      bd.addEventListener('click', ev => { if (ev.target === bd) bd.classList.add('hidden'); });
    });

    // Confirmação genérica
    $('confirmModalOkBtn').addEventListener('click', async () => {
      const cb = state.confirmCallback;
      const note = $('confirmModalNote').value.trim();
      state.confirmCallback = null;
      closeModal('confirmModal');
      if (typeof cb === 'function') await cb(note);
    });

    // Command Palette (Ctrl + K)
    $('cmdkTriggerBtn').addEventListener('click', openCmdk);
    $('cmdkCloseBtn').addEventListener('click', closeCmdk);
    $('cmdkBackdrop').addEventListener('click', ev => { if (ev.target === $('cmdkBackdrop')) closeCmdk(); });
    $('cmdkInput').addEventListener('input', ev => { state.cmdkIndex = 0; renderCmdkResults(ev.target.value); });
    $('cmdkInput').addEventListener('keydown', ev => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        state.cmdkIndex = (state.cmdkIndex + 1) % Math.max(1, state.cmdkItems.length);
        renderCmdkResults($('cmdkInput').value);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        state.cmdkIndex = (state.cmdkIndex - 1 + state.cmdkItems.length) % Math.max(1, state.cmdkItems.length);
        renderCmdkResults($('cmdkInput').value);
      } else if (ev.key === 'Enter') {
        ev.preventDefault();
        const picked = state.cmdkItems[state.cmdkIndex];
        if (picked) { closeCmdk(); picked.run(); }
      }
    });
    $('cmdkResults').addEventListener('click', ev => {
      const btn = ev.target.closest('[data-cmdk-idx]');
      if (!btn) return;
      const picked = state.cmdkItems[Number(btn.dataset.cmdkIdx)];
      if (picked) { closeCmdk(); picked.run(); }
    });

    document.addEventListener('keydown', ev => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if ($('cmdkBackdrop').classList.contains('hidden')) openCmdk();
        else closeCmdk();
      } else if (ev.key === 'Escape') {
        if (!$('cmdkBackdrop').classList.contains('hidden')) closeCmdk();
        else closeAllModals();
      }
    });

    // DELEGAÇÃO GLOBAL: fecha qualquer modal ([data-close-modal]) e executa [data-action]
    document.addEventListener('click', async ev => {
      const closeBtn = ev.target.closest('[data-close-modal]');
      if (closeBtn) {
        closeModal(closeBtn.dataset.closeModal);
        return;
      }

      const el = ev.target.closest('[data-action]');
      if (!el) return;
      const action = el.dataset.action;
      const id = el.dataset.id;

      if (action === 'slot-click') {
        const s = findShiftByIdOrKey(id, el.dataset.sector, el.dataset.date, el.dataset.slot);
        if (s) openShiftModal(s, el.dataset.date, el.dataset.slot, el.dataset.sector);
      } else if (action === 'slot-empty-click') {
        if (isEffectiveCoord()) openShiftModal(null, el.dataset.date, el.dataset.slot, el.dataset.sector);
      } else if (action === 'open-offer-shift') {
        const o = findShiftByIdOrKey(id);
        if (o) openShiftModal(o, o.data, o.slot, o.setor_id);
      } else if (action === 'accept-offer') {
        confirmAcceptOffer(id);
      } else if (action === 'cancel-offer') {
        confirmCancelOffer(id);
      } else if (action === 'claim-shift') {
        confirmClaimOpenShift(id);
      } else if (action === 'edit-fixed-rule') {
        const rule = state.fixedRules.find(r => r.id === id);
        if (rule) openFixedRuleModal(rule);
      } else if (action === 'ack-notice') {
        setSyncing(true, 'Registrando ciência...');
        try {
          await callServer('apiAcknowledgeNotice', state.token, id);
          if (state.readNoticeIds.indexOf(id) === -1) state.readNoticeIds.push(id);
          updateNavBadges();
          renderNotices();
          refreshIcons();
          showToast('Ciência registrada com sucesso.', 'success');
        } catch (err) { handleServerError(err); }
        finally { setSyncing(false); }
      } else if (action === 'toggle-notice') {
        const nextActive = el.dataset.active === '1';
        setSyncing(true, 'Atualizando aviso...');
        try {
          await callServer('apiToggleNoticeActive', state.token, id, nextActive);
          showToast(nextActive ? 'Aviso reativado.' : 'Aviso arquivado.', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) { handleServerError(err); }
        finally { setSyncing(false); }
      } else if (action === 'quick-approve-user') {
        const crm = el.dataset.crm;
        setSyncing(true, 'Aprovando médico...');
        try {
          await callServer('apiManageUser', state.token, { crm_key: crm, status: 'ACTIVE' });
          showToast(fmtCrm(crm) + ' aprovado!', 'success');
          await loadBootstrap(state.monthKey);
        } catch (err) { handleServerError(err); }
        finally { setSyncing(false); }
      } else if (action === 'edit-user') {
        const u = state.users.find(x => x.crm_key === el.dataset.crm);
        if (u) openUserModal(u);
      } else if (action === 'edit-sector') {
        const s = state.sectors.find(x => x.id === id);
        if (s) openSectorModal(s);
      }
    });
  }

  async function changeMonth(delta) {
    const next = shiftMonth(state.monthKey, delta);
    state.monthKey = next;
    $('monthLabel').textContent = fmtMonthLabel(next);
    try { await loadBootstrap(next); }
    catch (err) { handleServerError(err); }
  }

  /* Ponte para o módulo finance.js */
  window.PlantaoBridge = {
    $, state, callServer, handleServerError, showToast, setSyncing, setBtnBusy,
    openModal, closeModal, openConfirm, refreshIcons, esc, isTrue, safeHex,
    isEffectiveCoord, effectiveSectorId, activeVisibleSectors, getSector,
    fmtMonthLabel, fmtDateBR, fmtDateTimeBR, fmtCrm, todayIso, nowPartsSP,
    downloadBlob, emptyHtml, readStore, writeStore, renderSectorTabs, setBadge
  };

  /* Arranque */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
})();
