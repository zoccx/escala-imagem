/* ==========================================================================
   PlantãoImagem — Controlador Financeiro v2.5 (Parte 3 de 3 — Final)
   - Contagem automática unificada em Plantões (6h): 07h=1, 13h=1, 19h=2
   - Edição rápida de valores base (Plantão 6h, Acionamento e Coordenação)
   - Edição / exclusão rápida de tipos de exames e condições
   - Relatório Individual (Médico + Coordenador), Relatório Geral e Faturamento
   - Coordenação Médica com opção de Nota Fiscal separada ou somada
   ========================================================================== */
(function () {
  'use strict';

  const PRIVACY_KEY = 'pi_fin_privacy_blur';
  const COORD_SEP_NF_KEY = 'pi_coord_separate_nf';

  const RATE_TYPE_META = {
    PLANTAO_6H:  { label: 'Plantão (6h)',     cls: 'badge-blue',   unit: 'plantão 6h' },
    ACIONAMENTO: { label: 'Acionamento',      cls: 'badge-violet', unit: 'acionamento' },
    EXAME_EXTRA: { label: 'Exame específico', cls: 'badge-teal',   unit: 'exame' },
    OUTRO:       { label: 'Outra condição',   cls: 'badge-slate',  unit: 'unid.' }
  };

  const fin = {
    overview: null,
    adminTab: 'CLOSINGS', // CLOSINGS | INDIVIDUAL | BILLING | RATES
    adminSector: 'ALL',
    closingSearch: '',
    closingStatus: 'ALL',
    selectedIndKey: '',
    billingStatus: 'ALL',
    billingHideZero: true,
    billingIncludeCoord: true,
    coordSeparateNf: true,
    privacyBlur: false,
    initialized: false
  };

  function B() {
    return window.PlantaoBridge;
  }

  /* ========================================================================
     1. Utilitários Monetários, Contagem 6h & Privacidade
     ======================================================================== */

  function parseMoney(val) {
    if (typeof val === 'number') return isFinite(val) ? val : 0;
    let s = String(val == null ? '' : val).trim();
    if (!s) return 0;
    const neg = s.indexOf('-') !== -1;
    s = s.replace(/[^0-9.,]/g, '');
    if (!s) return 0;
    if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
        s = s.replace(/\./g, '').replace(',', '.');
      } else {
        s = s.replace(/,/g, '');
      }
    } else if (s.indexOf(',') !== -1) {
      s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    if (isNaN(n)) return 0;
    return neg ? -Math.abs(n) : n;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function fmtBRL(n) {
    const val = round2(n);
    const sign = val < 0 ? '-' : '';
    const parts = Math.abs(val).toFixed(2).split('.');
    const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return sign + 'R$ ' + intPart + ',' + parts[1];
  }

  function fmtMoneyInput(n) {
    return round2(n).toFixed(2).replace('.', ',');
  }

  function total6hFromObj(obj) {
    if (!obj) return 0;
    return (parseInt(obj.qtd_plantoes_6h || '0', 10) || 0) +
      ((parseInt(obj.qtd_plantoes_12h || '0', 10) || 0) * 2);
  }

  function auto6hFromRow(row) {
    if (!row) return 0;
    return (parseInt(row.auto_6h || '0', 10) || 0) +
      ((parseInt(row.auto_12h || '0', 10) || 0) * 2);
  }

  function csvCell(val) {
    let s = String(val == null ? '' : val);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function ensureViewSectionsMounted() {
    const main = document.querySelector('main.content-area');
    if (!main) return;
    ['view-my-finance', 'view-finance-admin'].forEach(id => {
      const sec = document.getElementById(id);
      if (sec && sec.parentElement !== main) main.appendChild(sec);
    });
  }

  function applyPrivacyState(blurred) {
    const b = B();
    fin.privacyBlur = Boolean(blurred);
    document.body.classList.toggle('fin-privacy-blur', fin.privacyBlur);
    b.writeStore(PRIVACY_KEY, fin.privacyBlur ? '1' : '0');

    document.querySelectorAll('[data-privacy-icon]').forEach(el => {
      el.setAttribute('data-lucide', fin.privacyBlur ? 'eye' : 'eye-off');
    });
    document.querySelectorAll('[data-privacy-label]').forEach(el => {
      el.textContent = fin.privacyBlur ? 'Exibir valores' : 'Ocultar valores';
    });
    b.refreshIcons();
  }

  function togglePrivacy() {
    applyPrivacyState(!fin.privacyBlur);
  }

  /* ========================================================================
     2. Carregamento dos Dados Financeiros
     ======================================================================== */

  async function fetchFinanceOverview(silent) {
    const b = B();
    if (!b || !b.state.token) return null;
    if (!silent) b.setSyncing(true, 'Carregando valores...');
    try {
      const sectorArg = b.isEffectiveCoord() ? 'ALL' : b.effectiveSectorId();
      const res = await b.callServer('apiGetFinanceOverview', b.state.token, b.state.monthKey, sectorArg);
      fin.overview = res;

      const myNfReleased = Boolean(res.mySummary && res.mySummary.status_nf === 'LIBERADO_NF');
      const badgeEl = b.$('badgeMyNf');
      if (badgeEl) badgeEl.classList.toggle('hidden', !myNfReleased);

      return res;
    } catch (err) {
      b.handleServerError(err);
      return null;
    } finally {
      if (!silent) b.setSyncing(false);
    }
  }

  async function loadMyFinance() {
    ensureInit();
    ensureViewSectionsMounted();
    const res = await fetchFinanceOverview(false);
    if (res) renderMyFinance();
  }

  async function loadFinanceAdmin() {
    ensureInit();
    ensureViewSectionsMounted();
    const res = await fetchFinanceOverview(false);
    if (res) renderFinanceAdmin();
  }

  /* ========================================================================
     3. View 12: Meus Valores & Controle Pessoal (Médicos + Coordenador)
     ======================================================================== */

  function renderMyFinance() {
    const b = B();
    const data = fin.overview;
    if (!data || !data.mySummary) return;

    const sum = data.mySummary;
    const sec = b.getSector(sum.setor_id);
    const monthLbl = b.fmtMonthLabel(sum.mes_ref);
    const released = sum.status_nf === 'LIBERADO_NF';
    const total6h = total6hFromObj(sum);
    const isCoord = b.isEffectiveCoord();
    const coordFee = isCoord ? round2(data.coordinationFee || 0) : 0;
    const displayGrandTotal = (isCoord && !fin.coordSeparateNf && coordFee > 0)
      ? round2(sum.valor_total + coordFee)
      : sum.valor_total;

    b.$('myFinSubtitle').textContent = 'Competência ' + monthLbl + ' · Apenas os seus valores e seu controle individual.';
    b.$('myFinMonthTag').textContent = monthLbl;
    b.$('myFinGrandTotal').textContent = fmtBRL(displayGrandTotal);
    b.$('myFinSectorTag').textContent = (sec ? sec.nome : sum.setor_id) + ' · ' + b.fmtCrm(b.state.user.crm_key);
     const projEl = b.$('myFinSectorTag');
    if (sum.has_plantao && (sum.projected_6h || 0) > total6h) {
      projEl.innerHTML += ' · <span style="color:var(--primary);font-weight:700;">Projeção do mês: ' +
        b.esc(sum.projected_6h) + '× 6h (<span class="money-val">' + b.esc(fmtBRL(sum.projected_total || 0)) + '</span>)</span>';
    }
    if (sum.has_holiday_double) {
      projEl.innerHTML += ' <span class="badge badge-amber" title="Inclui período com valor dobrado (24/12, 25/12, 31/12 ou 01/01)">★ 2x</span>';
    }

    // Banner de Status da Nota Fiscal
    const banner = b.$('myNfStatusBanner');
    banner.className = 'nf-status-banner ' + (released ? 'nf-released' : 'nf-pending');
    b.$('myNfStatusIcon').setAttribute('data-lucide', released ? 'badge-check' : 'clock');

    if (released) {
      b.$('myNfStatusTitle').textContent = 'Nota Fiscal LIBERADA para solicitação';
      b.$('myNfStatusDesc').textContent =
        'A Coordenação concluiu a conferência de ' + monthLbl +
        (sum.liberado_em ? ' em ' + b.fmtDateTimeBR(sum.liberado_em) : '') +
        '. Você já pode encaminhar o valor total ao seu contador para emissão da NF.';
      b.$('myNfStatusBadge').className = 'badge badge-green';
      b.$('myNfStatusBadge').textContent = 'Liberado para NF';
    } else {
      b.$('myNfStatusTitle').textContent = 'Em conferência — ainda NÃO solicitar Nota Fiscal';
      b.$('myNfStatusDesc').textContent =
        'A Coordenação ainda está conferindo os exames e acionamentos de ' + monthLbl +
        '. Aguarde o status mudar para "Liberado para NF" antes de pedir a nota ao seu contador.';
      b.$('myNfStatusBadge').className = 'badge badge-amber';
      b.$('myNfStatusBadge').textContent = 'Aguardando liberação';
    }

    // Composição detalhada unificada (Plantões em 6h + Exames/Acionamentos)
    const rows = [];
    if (sum.has_plantao) {
      rows.push(breakdownRowHtml(
        'Total de Plantões (6h)',
        total6h + ' × ' + fmtBRL(sum.valor_unit_6h) + ' (07h=1 · 13h=1 · 19h=2)',
        sum.total_plantoes
      ));
    }

    if (Array.isArray(sum.itens) && sum.itens.length) {
      sum.itens.forEach(it => {
        rows.push(breakdownRowHtml(
          it.nome,
          it.quantidade + ' × ' + fmtBRL(it.valor_unitario),
          it.subtotal
        ));
      });
    } else if (!sum.has_plantao) {
      rows.push(
        '<div class="fin-breakdown-row"><span class="muted">Nenhum acionamento ou exame lançado pela Coordenação neste mês.</span><span class="money-val muted">R$ 0,00</span></div>'
      );
    }

    if (round2(sum.ajuste_valor) !== 0) {
      rows.push(breakdownRowHtml(
        'Ajuste da Coordenação' + (sum.ajuste_motivo ? ' (' + sum.ajuste_motivo + ')' : ''),
        'Ajuste manual',
        sum.ajuste_valor
      ));
    }

    if (isCoord && !fin.coordSeparateNf && coordFee > 0) {
      rows.push(breakdownRowHtml(
        'Coordenação Médica (somada em nota única)',
        'Competência ' + monthLbl,
        coordFee
      ));
    }

    rows.push(
      '<div class="fin-breakdown-total mt-2">' +
        '<span>' + (isCoord && !fin.coordSeparateNf && coordFee > 0 ? 'Total Geral (Produção + Coordenação)' : 'Total a Receber (Produção)') + '</span>' +
        '<span class="money-val">' + fmtBRL(displayGrandTotal) + '</span>' +
      '</div>'
    );
    b.$('myFinBreakdown').innerHTML = rows.join('');

    const obsBox = b.$('myFinCoordObsBox');
    if (sum.observacoes_coord) {
      obsBox.innerHTML = '<strong>Observação da Coordenação:</strong> ' + b.esc(sum.observacoes_coord);
      obsBox.classList.remove('hidden');
    } else {
      obsBox.classList.add('hidden');
    }

    // Cartão da Coordenação Médica (exclusivo do Coordenador)
    const coordCard = b.$('myFinCoordFeeCard');
    if (coordCard) {
      coordCard.classList.toggle('hidden', !isCoord);
      if (isCoord) {
        b.$('myCoordFeeVal').textContent = fmtBRL(coordFee);
        b.$('myCoordSeparateNf').checked = fin.coordSeparateNf;
        b.$('myCoordNfModeBadge').textContent = fin.coordSeparateNf ? 'Notas separadas' : 'Nota única';
        b.$('myCoordNfModeBadge').className = 'badge ' + (fin.coordSeparateNf ? 'badge-violet' : 'badge-blue');
        b.$('myCoordCombinedHint').innerHTML = fin.coordSeparateNf
          ? 'NF 1 (Produção Individual): <strong class="money-val">' + b.esc(fmtBRL(sum.valor_total)) + '</strong> · NF 2 (Coordenação): <strong class="money-val">' + b.esc(fmtBRL(coordFee)) + '</strong>'
          : 'Nota única somada (Produção + Coordenação): <strong class="money-val">' + b.esc(fmtBRL(round2(sum.valor_total + coordFee))) + '</strong>';
        if (b.$('btnCopyCoordNf')) b.$('btnCopyCoordNf').classList.toggle('hidden', !fin.coordSeparateNf);
        if (b.$('btnPrintCoordNf')) b.$('btnPrintCoordNf').classList.toggle('hidden', !fin.coordSeparateNf);
      }
    }

    renderPersonalControlPanel(data);
    b.refreshIcons();
  }

  function breakdownRowHtml(title, detail, amount) {
    const b = B();
    return '<div class="fin-breakdown-row">' +
      '<div style="min-width:0;">' +
        '<div class="font-semibold">' + b.esc(title) + '</div>' +
        '<div class="text-xs muted money-val">' + b.esc(detail) + '</div>' +
      '</div>' +
      '<strong class="money-val">' + b.esc(fmtBRL(amount)) + '</strong>' +
    '</div>';
  }

  function renderPersonalControlPanel(data) {
    const b = B();
    const sum = data.mySummary;
    const today = b.todayIso();
    const dateInput = b.$('pcDate');
    if (!dateInput.value || dateInput.value.slice(0, 7) !== sum.mes_ref) {
      dateInput.value = today.slice(0, 7) === sum.mes_ref ? today : (sum.mes_ref + '-01');
    }

    const mySectorId = b.state.user.setor_id;
    const selectableRates = (data.rateTable || []).filter(r =>
      r.setor_id === mySectorId && r.ativo && r.tipo !== 'PLANTAO_6H'
    );
    const sel = b.$('pcItem');
    if (!selectableRates.length) {
      sel.innerHTML = '<option value="">A Coordenação ainda não cadastrou itens/exames para este setor</option>';
      b.$('btnSavePersonalControl').disabled = true;
    } else {
      sel.innerHTML = selectableRates.map(r =>
        '<option value="' + b.esc(r.id) + '">' + b.esc(r.nome) + ' (' + b.esc(fmtBRL(r.valor)) + ')</option>'
      ).join('');
      b.$('btnSavePersonalControl').disabled = false;
    }

    const pSum = sum.personal_summary || { itens: [], total_estimado: 0 };
    b.$('pcEstimatedTotal').textContent = fmtBRL(pSum.total_estimado);

    const logs = data.myPersonalLogs || [];
    const tbody = b.$('personalControlTableBody');
    if (!logs.length) {
      tbody.innerHTML = '<tr><td colspan="4">' + b.emptyHtml('clipboard-check', 'Sem anotações neste mês', 'Use o formulário acima para registrar seus exames extras ou acionamentos.') + '</td></tr>';
      return;
    }

    tbody.innerHTML = logs.map(l =>
      '<tr>' +
        '<td class="mono text-xs font-semibold">' + b.esc(b.fmtDateBR(l.data)) + '</td>' +
        '<td><div class="font-semibold text-sm">' + b.esc(l.item_nome) + '</div>' +
          (l.observacoes ? '<div class="text-xs muted">' + b.esc(l.observacoes) + '</div>' : '') +
        '</td>' +
        '<td class="mono font-bold">' + b.esc(l.quantidade) + '</td>' +
        '<td style="text-align:right;">' +
          '<button type="button" class="btn btn-ghost btn-icon btn-sm" data-fin-action="delete-personal" data-id="' + b.esc(l.id) + '" title="Remover anotação">' +
            '<i data-lucide="trash-2"></i>' +
          '</button>' +
        '</td>' +
      '</tr>'
    ).join('');
  }

  /* --- Helpers de Cópia & Impressão de Demonstrativo Individual + NF Coordenação --- */

  function buildIndividualNfText(params) {
    const b = B();
    const { doctorName, crmKey, sectorId, mesRef, hasPlantao, total6h, val6h, totalPlantoes, itens, ajusteValor, ajusteMotivo, valorTotal, statusNf, liberadoEm, obsCoord, extraCoordFee } = params;
    const sec = b.getSector(sectorId);
    const monthLbl = b.fmtMonthLabel(mesRef);
    const finalTotal = extraCoordFee > 0 ? round2(valorTotal + extraCoordFee) : valorTotal;

    const lines = [
      'SOLICITAÇÃO DE NOTA FISCAL — ' + (b.state.config.app_name || 'PlantãoImagem'),
      'Serviço: ' + (b.state.config.hospital_nome || 'Diagnóstico por Imagem'),
      'Referência: ' + monthLbl,
      'Plantonista: ' + doctorName + ' (' + b.fmtCrm(crmKey) + ')',
      'Setor: ' + (sec ? sec.nome : sectorId),
      '',
      'DETALHAMENTO CONFERIDO:'
    ];
    if (hasPlantao) {
      lines.push('• Total de Plantões (6h): ' + total6h + ' × ' + fmtBRL(val6h) + ' = ' + fmtBRL(totalPlantoes));
    }
    (itens || []).forEach(it => {
      lines.push('• ' + it.nome + ': ' + it.quantidade + ' × ' + fmtBRL(it.valor_unitario) + ' = ' + fmtBRL(it.subtotal));
    });
    if (round2(ajusteValor) !== 0) {
      lines.push('• Ajuste: ' + fmtBRL(ajusteValor) + (ajusteMotivo ? ' (' + ajusteMotivo + ')' : ''));
    }
    if (extraCoordFee > 0) {
      lines.push('• Coordenação Médica: ' + fmtBRL(extraCoordFee));
    }
    lines.push('');
    lines.push('VALOR TOTAL DA NOTA FISCAL: ' + fmtBRL(finalTotal));
    if (obsCoord) lines.push('Observação: ' + obsCoord);
    lines.push('Status: ' + (statusNf === 'LIBERADO_NF'
      ? 'LIBERADO PELA COORDENAÇÃO' + (liberadoEm ? ' em ' + b.fmtDateTimeBR(liberadoEm) : '')
      : 'EM CONFERÊNCIA'));
    return lines.join('\n');
  }

  function printIndividualStatementHtml(params) {
    const b = B();
    const { doctorName, crmKey, sectorId, mesRef, hasPlantao, total6h, val6h, totalPlantoes, itens, ajusteValor, ajusteMotivo, valorTotal, statusNf, liberadoEm, obsCoord, extraCoordFee } = params;
    const sec = b.getSector(sectorId);
    const now = b.nowPartsSP();
    const released = statusNf === 'LIBERADO_NF';
    const finalTotal = extraCoordFee > 0 ? round2(valorTotal + extraCoordFee) : valorTotal;

    const trs = [];
    if (hasPlantao) {
      trs.push('<tr><td>Total de Plantões (6h)</td><td class="ps-stmt-num">' + total6h + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(val6h)) + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(totalPlantoes)) + '</td></tr>');
    }
    (itens || []).forEach(it => {
      trs.push('<tr><td>' + b.esc(it.nome) + '</td><td class="ps-stmt-num">' + it.quantidade + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(it.valor_unitario)) + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(it.subtotal)) + '</td></tr>');
    });
    if (round2(ajusteValor) !== 0) {
      trs.push('<tr><td>Ajuste' + (ajusteMotivo ? ' (' + b.esc(ajusteMotivo) + ')' : '') + '</td><td class="ps-stmt-num">1</td><td class="ps-stmt-num">' + b.esc(fmtBRL(ajusteValor)) + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(ajusteValor)) + '</td></tr>');
    }
    if (extraCoordFee > 0) {
      trs.push('<tr><td>Coordenação Médica</td><td class="ps-stmt-num">1</td><td class="ps-stmt-num">' + b.esc(fmtBRL(extraCoordFee)) + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(extraCoordFee)) + '</td></tr>');
    }
    if (!trs.length) {
      trs.push('<tr><td colspan="4" style="color:#64748B;">Nenhum item lançado nesta competência.</td></tr>');
    }

    const area = b.$('printSheetArea');
    area.classList.add('print-statement');
    area.innerHTML =
      '<div class="ps-header">' +
        '<div>' +
          '<div class="ps-title">' + b.esc(b.state.config.app_name || 'PlantãoImagem') + ' — Relatório Individual</div>' +
          '<div class="ps-sub">' + b.esc(b.state.config.hospital_nome || 'Diagnóstico por Imagem') + ' · Referência ' + b.esc(b.fmtMonthLabel(mesRef)) + '</div>' +
        '</div>' +
        '<div class="ps-meta">' +
          '<div><strong>' + b.esc(doctorName) + '</strong></div>' +
          '<div>' + b.esc(sec ? sec.nome : sectorId) + '</div>' +
        '</div>' +
      '</div>' +
      '<table class="ps-stmt-table">' +
        '<thead><tr><th>Descrição</th><th class="ps-stmt-num">Qtd</th><th class="ps-stmt-num">Valor Unit.</th><th class="ps-stmt-num">Subtotal</th></tr></thead>' +
        '<tbody>' + trs.join('') + '</tbody>' +
      '</table>' +
      '<div class="ps-stmt-total">' +
        '<span>TOTAL A PAGAR (NF)</span>' +
        '<span>' + b.esc(fmtBRL(finalTotal)) + '</span>' +
      '</div>' +
      (obsCoord ? '<div style="margin-top:3mm;font-size:8.5pt;color:#334155;"><strong>Observação da Coordenação:</strong> ' + b.esc(obsCoord) + '</div>' : '');

    setTimeout(() => window.print(), 80);
  }

  async function handleCopyNfSummary() {
    const b = B();
    const data = fin.overview;
    if (!data || !data.mySummary) return;
    const sum = data.mySummary;

    if (sum.status_nf !== 'LIBERADO_NF') {
      b.showToast('Fechamento ainda em conferência. Aguarde a liberação da Coordenação antes de solicitar a Nota Fiscal ao contador.', 'warning');
      return;
    }

    const extraCoordFee = (b.isEffectiveCoord() && !fin.coordSeparateNf) ? round2(data.coordinationFee || 0) : 0;
    const text = buildIndividualNfText({
      doctorName: b.state.user.nome_completo,
      crmKey: b.state.user.crm_key,
      sectorId: sum.setor_id,
      mesRef: sum.mes_ref,
      hasPlantao: sum.has_plantao,
      total6h: total6hFromObj(sum),
      val6h: sum.valor_unit_6h,
      totalPlantoes: sum.total_plantoes,
      itens: sum.itens,
      ajusteValor: sum.ajuste_valor,
      ajusteMotivo: sum.ajuste_motivo,
      valorTotal: sum.valor_total,
      statusNf: sum.status_nf,
      liberadoEm: sum.liberado_em,
      obsCoord: sum.observacoes_coord,
      extraCoordFee: extraCoordFee
    });

    try {
      await navigator.clipboard.writeText(text);
      b.showToast('Resumo para o contador copiado!', 'success');
    } catch (_) {
      b.showToast('Não foi possível copiar automaticamente. Use "Imprimir demonstrativo".', 'warning');
    }
  }

  function handlePrintMyStatement() {
    const b = B();
    const data = fin.overview;
    if (!data || !data.mySummary) return;
    const sum = data.mySummary;
    const extraCoordFee = (b.isEffectiveCoord() && !fin.coordSeparateNf) ? round2(data.coordinationFee || 0) : 0;

    printIndividualStatementHtml({
      doctorName: b.state.user.nome_completo,
      crmKey: b.state.user.crm_key,
      sectorId: sum.setor_id,
      mesRef: sum.mes_ref,
      hasPlantao: sum.has_plantao,
      total6h: total6hFromObj(sum),
      val6h: sum.valor_unit_6h,
      totalPlantoes: sum.total_plantoes,
      itens: sum.itens,
      ajusteValor: sum.ajuste_valor,
      ajusteMotivo: sum.ajuste_motivo,
      valorTotal: sum.valor_total,
      statusNf: sum.status_nf,
      liberadoEm: sum.liberado_em,
      obsCoord: sum.observacoes_coord,
      extraCoordFee: extraCoordFee
    });
  }

  async function handleCopyCoordNf() {
    const b = B();
    const data = fin.overview;
    if (!data || !b.isEffectiveCoord()) return;
    const fee = round2(data.coordinationFee || 0);
    if (fee <= 0) {
      b.showToast('Defina primeiro o valor da Coordenação Médica em "Valores & Fechamento > Valores & Exames".', 'warning');
      return;
    }
    const monthLbl = b.fmtMonthLabel(data.monthKey);
    const lines = [
      'SOLICITAÇÃO DE NOTA FISCAL (SEPARADA) — COORDENAÇÃO MÉDICA',
      'Serviço: ' + (b.state.config.hospital_nome || 'Diagnóstico por Imagem'),
      'Referência: ' + monthLbl,
      'Coordenador Médico: ' + b.state.user.nome_completo + ' (' + b.fmtCrm(b.state.user.crm_key) + ')',
      'Descrição: Honorários de Coordenação Médica — ' + monthLbl,
      '',
      'VALOR TOTAL DA NOTA FISCAL: ' + fmtBRL(fee)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      b.showToast('Resumo da NF de Coordenação Médica copiado!', 'success');
    } catch (_) {
      b.showToast('Não foi possível copiar automaticamente.', 'warning');
    }
  }

  function handlePrintCoordNf() {
    const b = B();
    const data = fin.overview;
    if (!data || !b.isEffectiveCoord()) return;
    const fee = round2(data.coordinationFee || 0);
    if (fee <= 0) {
      b.showToast('Defina primeiro o valor da Coordenação Médica em "Valores & Fechamento > Valores & Exames".', 'warning');
      return;
    }
    const now = b.nowPartsSP();
    const monthLbl = b.fmtMonthLabel(data.monthKey);
    const area = b.$('printSheetArea');
    area.classList.add('print-statement');
    area.innerHTML =
      '<div class="ps-header">' +
        '<div>' +
          '<div class="ps-title">' + b.esc(b.state.config.app_name || 'PlantãoImagem') + ' — Coordenação Médica (NF Separada)</div>' +
          '<div class="ps-sub">' + b.esc(b.state.config.hospital_nome || 'Diagnóstico por Imagem') + ' · Referência ' + b.esc(monthLbl) + '</div>' +
        '</div>' +
        '<div class="ps-meta">' +
          '<div><strong>' + b.esc(b.state.user.nome_completo) + '</strong></div>' +
          '<div>' + b.esc(b.fmtCrm(b.state.user.crm_key)) + '</div>' +
          '<div>Emitido em ' + b.esc(b.fmtDateBR(now.date)) + ' às ' + b.esc(now.time) + '</div>' +
        '</div>' +
      '</div>' +
      '<table class="ps-stmt-table">' +
        '<thead><tr><th>Descrição</th><th class="ps-stmt-num">Competência</th><th class="ps-stmt-num">Valor</th></tr></thead>' +
        '<tbody><tr><td>Honorários de Coordenação Médica</td><td class="ps-stmt-num">' + b.esc(monthLbl) + '</td><td class="ps-stmt-num">' + b.esc(fmtBRL(fee)) + '</td></tr></tbody>' +
      '</table>' +
      '<div class="ps-stmt-total">' +
        '<span>VALOR TOTAL DA NOTA FISCAL (COORDENAÇÃO)</span>' +
        '<span>' + b.esc(fmtBRL(fee)) + '</span>' +
      '</div>';
    setTimeout(() => window.print(), 80);
  }

  /* ========================================================================
     4. View 13: Valores & Fechamento Mensal (Exclusivo Coordenador)
     ======================================================================== */

  function renderFinanceAdmin() {
    const b = B();
    const data = fin.overview;
    if (!data || !b.isEffectiveCoord()) return;

    b.$('finAdminSubtitle').textContent = 'Referência ' + b.fmtMonthLabel(data.monthKey) + ' · Contagem automática da escala em plantões de 6h, relatórios e liberação de NF.';
    b.renderSectorTabs('finAdminSectorTabs', fin.adminSector, 'fin-admin-sector', true);

    document.querySelectorAll('[data-fin-admin-tab]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.finAdminTab === fin.adminTab);
    });
    if (b.$('finClosingsFilterBar')) b.$('finClosingsFilterBar').classList.toggle('hidden', fin.adminTab !== 'CLOSINGS');
    if (b.$('finAdminClosingsPanel')) b.$('finAdminClosingsPanel').classList.toggle('hidden', fin.adminTab !== 'CLOSINGS');
    if (b.$('finAdminIndividualPanel')) b.$('finAdminIndividualPanel').classList.toggle('hidden', fin.adminTab !== 'INDIVIDUAL');
    if (b.$('finAdminBillingPanel')) b.$('finAdminBillingPanel').classList.toggle('hidden', fin.adminTab !== 'BILLING');
    if (b.$('finAdminRatesPanel')) b.$('finAdminRatesPanel').classList.toggle('hidden', fin.adminTab !== 'RATES');

    const rows = (data.coordClosings || []).filter(r => fin.adminSector === 'ALL' || r.setor_id === fin.adminSector);
    const prodTotal = rows.reduce((acc, r) => round2(acc + (r.closing.valor_total || 0)), 0);
    const coordFee = round2(data.coordinationFee || 0);
    const releasedCount = rows.filter(r => r.closing.status_nf === 'LIBERADO_NF').length;
    const total6hAll = rows.reduce((acc, r) => acc + (r.has_plantao ? total6hFromObj(r.closing) : 0), 0);

    const kpis = [
      { label: 'Total Produção', value: fmtBRL(prodTotal), meta: b.fmtMonthLabel(data.monthKey) + (total6hAll ? ' · ' + total6hAll + ' plantões (6h)' : ''), icon: 'banknote', color: 'blue', money: true },
      { label: 'Coordenação Médica', value: fmtBRL(coordFee), meta: 'Nota separada ou somada', icon: 'shield-check', color: 'violet', money: true },
      { label: 'NFs liberadas', value: releasedCount, meta: 'de ' + rows.length + ' médico(s)', icon: 'badge-check', color: 'green' },
      { label: 'Em conferência', value: rows.length - releasedCount, meta: 'NF ainda bloqueada', icon: 'clock', color: 'amber' }
    ];

    b.$('finAdminKpiGrid').innerHTML = kpis.map(k =>
      '<div class="kpi-card">' +
        '<div>' +
          '<div class="kpi-label">' + b.esc(k.label) + '</div>' +
          '<div class="kpi-value' + (k.money ? ' money-val' : '') + '" style="' + (k.money ? 'font-size:1.3rem;' : '') + '">' + b.esc(k.value) + '</div>' +
          '<div class="kpi-meta">' + b.esc(k.meta) + '</div>' +
        '</div>' +
        '<div class="kpi-icon ' + k.color + '"><i data-lucide="' + k.icon + '"></i></div>' +
      '</div>'
    ).join('');

    if (fin.adminTab === 'CLOSINGS') {
      renderAdminClosingsTable(rows);
    } else if (fin.adminTab === 'INDIVIDUAL') {
      renderAdminIndividualTab(rows);
    } else if (fin.adminTab === 'BILLING') {
      renderAdminBillingSummary(rows);
    } else {
      renderAdminRatesTab();
    }
    b.refreshIcons();
  }

  /* --- Aba 1: Relatório Geral --- */
  function renderAdminClosingsTable(rows) {
    const b = B();
    const q = fin.closingSearch.trim().toLowerCase();
    const filtered = rows.filter(r => {
      if (fin.closingStatus !== 'ALL' && r.closing.status_nf !== fin.closingStatus) return false;
      if (q) {
        const hay = [r.nome_completo, r.display_name, r.crm_key, b.fmtCrm(r.crm_key), r.setor_id].join(' ').toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    const tbody = b.$('finClosingsTableBody');
    if (!filtered.length) {
      tbody.innerHTML = '<tr><td colspan="9">' + b.emptyHtml('receipt', 'Nenhum médico encontrado', 'Ajuste os filtros de setor ou status.') + '</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(r => {
      const c = r.closing;
      const sec = b.getSector(r.setor_id);
      const secColor = b.safeHex(sec ? sec.cor_hex : '#2563EB');
      const released = c.status_nf === 'LIBERADO_NF';
      const t6h = r.has_plantao ? total6hFromObj(c) : 0;

      const itensList = Array.isArray(c.itens) ? c.itens : [];
      const itensCell = itensList.length
        ? itensList.map(it => '<strong>' + it.quantidade + '×</strong> ' + b.esc(it.nome)).join(' · ')
        : '<span class="muted">0</span>';

      return '<tr>' +
        '<td><div class="font-semibold">' + b.esc(r.nome_completo) + '</div><div class="crm-chip mt-1">' + b.esc(b.fmtCrm(r.crm_key)) + '</div></td>' +
        '<td><span class="badge" style="background:' + b.esc(secColor) + '1F;color:' + b.esc(secColor) + ';">' + b.esc(sec ? sec.nome_curto : r.setor_id) + '</span></td>' +
        '<td class="mono font-bold">' +
          (r.has_plantao
            ? t6h +
              (r.has_holiday_double ? ' <span class="badge badge-amber" style="font-size:0.68rem;padding:1px 5px;" title="Inclui período dobrado (2x)">★ 2x</span>' : '') +
              ((r.projected_6h || 0) > t6h ? '<div class="text-xs muted font-semibold">Proj.: ' + r.projected_6h + ' (' + b.esc(fmtBRL(r.projected_total || 0)) + ')</div>' : '')
            : '<span class="text-xs muted">—</span>') +
        '</td>' +
        '<td class="text-xs" style="max-width:210px;">' + itensCell + '</td>' +
        '<td class="money-val">' + (r.has_plantao ? b.esc(fmtBRL(c.total_plantoes)) : '<span class="muted">—</span>') + '</td>' +
        '<td class="money-val">' + b.esc(fmtBRL(c.total_itens)) + '</td>' +
        '<td><strong class="money-val">' + b.esc(fmtBRL(c.valor_total)) + '</strong>' + (c.saved ? '' : '<div class="text-xs faint">Automático</div>') + '</td>' +
        '<td><span class="badge ' + (released ? 'badge-green' : 'badge-amber') + '">' + (released ? 'NF Liberada' : 'Em conferência') + '</span></td>' +
        '<td style="text-align:right;"><div class="row-actions">' +
          '<button type="button" class="btn btn-ghost btn-icon btn-sm" data-fin-action="view-individual" data-sector="' + b.esc(r.setor_id) + '" data-crm="' + b.esc(r.crm_key) + '" title="Ver relatório individual"><i data-lucide="user-check"></i></button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-fin-action="open-closing" data-sector="' + b.esc(r.setor_id) + '" data-crm="' + b.esc(r.crm_key) + '">Conferir</button>' +
          (released
            ? '<button type="button" class="btn btn-ghost btn-sm" data-fin-action="toggle-nf" data-release="0" data-sector="' + b.esc(r.setor_id) + '" data-crm="' + b.esc(r.crm_key) + '">Bloquear</button>'
            : '<button type="button" class="btn btn-success btn-sm" data-fin-action="toggle-nf" data-release="1" data-sector="' + b.esc(r.setor_id) + '" data-crm="' + b.esc(r.crm_key) + '">Liberar NF</button>') +
        '</div></td>' +
      '</tr>';
    }).join('');
  }

  /* --- Aba 2: Relatório Individual (Visão do Coordenador) --- */
  function renderAdminIndividualTab(rows) {
    const b = B();
    const sel = b.$('finIndDoctorSelect');
    const container = b.$('finIndReportContainer');
    const actionsEl = b.$('finIndActionBtns');
    if (!sel || !container) return;

    if (!rows.length) {
      sel.innerHTML = '<option value="">Nenhum médico disponível</option>';
      actionsEl.innerHTML = '';
      container.innerHTML = b.emptyHtml('user-check', 'Nenhum médico encontrado', 'Selecione outro setor ou cadastre médicos ativos.');
      return;
    }

    const keys = rows.map(r => r.setor_id + '|' + r.crm_key);
    if (!fin.selectedIndKey || keys.indexOf(fin.selectedIndKey) === -1) {
      fin.selectedIndKey = keys[0];
    }

    sel.innerHTML = rows.map(r => {
      const k = r.setor_id + '|' + r.crm_key;
      const sec = b.getSector(r.setor_id);
      return '<option value="' + b.esc(k) + '"' + (k === fin.selectedIndKey ? ' selected' : '') + '>' +
        b.esc(r.nome_completo) + ' · ' + b.esc(sec ? sec.nome_curto : r.setor_id) + ' (' + b.esc(fmtBRL(r.closing.valor_total)) + ')' +
      '</option>';
    }).join('');

    const row = rows.find(r => (r.setor_id + '|' + r.crm_key) === fin.selectedIndKey) || rows[0];
    const c = row.closing;
    const sec = b.getSector(row.setor_id);
    const monthLbl = b.fmtMonthLabel(fin.overview.monthKey);
    const released = c.status_nf === 'LIBERADO_NF';
    const t6h = row.has_plantao ? total6hFromObj(c) : 0;

    actionsEl.innerHTML =
      '<button type="button" class="btn btn-secondary btn-sm" data-fin-action="open-closing" data-sector="' + b.esc(row.setor_id) + '" data-crm="' + b.esc(row.crm_key) + '"><i data-lucide="pencil"></i>Conferir / Editar</button>' +
      (released
        ? '<button type="button" class="btn btn-ghost btn-sm" data-fin-action="toggle-nf" data-release="0" data-sector="' + b.esc(row.setor_id) + '" data-crm="' + b.esc(row.crm_key) + '">Bloquear NF</button>'
        : '<button type="button" class="btn btn-success btn-sm" data-fin-action="toggle-nf" data-release="1" data-sector="' + b.esc(row.setor_id) + '" data-crm="' + b.esc(row.crm_key) + '"><i data-lucide="badge-check"></i>Liberar NF</button>') +
      '<button type="button" class="btn btn-secondary btn-sm" data-fin-action="copy-ind-nf" data-sector="' + b.esc(row.setor_id) + '" data-crm="' + b.esc(row.crm_key) + '"><i data-lucide="copy"></i>Copiar</button>' +
      '<button type="button" class="btn btn-primary btn-sm" data-fin-action="print-ind-nf" data-sector="' + b.esc(row.setor_id) + '" data-crm="' + b.esc(row.crm_key) + '"><i data-lucide="printer"></i>Imprimir</button>';

    const detailRows = [];
    if (row.has_plantao) {
      detailRows.push(
        '<div class="ind-report-row">' +
          '<div class="ind-report-label">Total de Plantões (6h)' + (row.has_holiday_double ? ' <span class="badge badge-amber" style="font-size:0.68rem;padding:1px 5px;">★ 2x</span>' : '') + '</div>' +
          '<div class="ind-report-val mono">' + t6h + ' <span class="text-xs muted font-semibold money-val">(' + b.esc(fmtBRL(c.total_plantoes)) + ')</span></div>' +
        '</div>'
      );
      if ((row.projected_6h || 0) > t6h) {
        detailRows.push(
          '<div class="ind-report-row">' +
            '<div class="ind-report-label muted">Projeção do mês (escalados)</div>' +
            '<div class="ind-report-val mono muted">' + row.projected_6h + ' <span class="text-xs font-semibold money-val">(' + b.esc(fmtBRL(row.projected_total || 0)) + ')</span></div>' +
          '</div>'
        );
      }
    }
     
    const itens = Array.isArray(c.itens) ? c.itens : [];
    if (itens.length) {
      itens.forEach(it => {
        detailRows.push(
          '<div class="ind-report-row">' +
            '<div class="ind-report-label">' + b.esc(it.nome) + '</div>' +
            '<div class="ind-report-val mono">' + it.quantidade + ' <span class="text-xs muted font-semibold money-val">(' + b.esc(fmtBRL(it.subtotal)) + ')</span></div>' +
          '</div>'
        );
      });
    } else {
      const sectorExtras = (fin.overview.rateTable || []).filter(it => it.setor_id === row.setor_id && it.ativo && it.tipo !== 'PLANTAO_6H');
      if (sectorExtras.length) {
        sectorExtras.forEach(it => {
          detailRows.push(
            '<div class="ind-report-row">' +
              '<div class="ind-report-label">' + b.esc(it.nome) + '</div>' +
              '<div class="ind-report-val mono muted">0 <span class="text-xs money-val">(R$ 0,00)</span></div>' +
            '</div>'
          );
        });
      }
    }

    if (round2(c.ajuste_valor) !== 0) {
      detailRows.push(
        '<div class="ind-report-row">' +
          '<div class="ind-report-label">Ajuste' + (c.ajuste_motivo ? ' (' + b.esc(c.ajuste_motivo) + ')' : '') + '</div>' +
          '<div class="ind-report-val money-val">' + b.esc(fmtBRL(c.ajuste_valor)) + '</div>' +
        '</div>'
      );
    }

    detailRows.push(
      '<div class="ind-report-row ind-total">' +
        '<div class="ind-report-label" style="color:var(--text);">Total a pagar</div>' +
        '<div class="ind-report-val money-val">' + b.esc(fmtBRL(c.valor_total)) + '</div>' +
      '</div>'
    );
    detailRows.push(
      '<div class="ind-report-row">' +
        '<div class="ind-report-label">Referência</div>' +
        '<div class="ind-report-val">' + b.esc(monthLbl) + '</div>' +
      '</div>'
    );

    container.innerHTML =
      '<div class="ind-report-card">' +
        '<div class="ind-report-head">' +
          '<div>' +
            '<div class="font-bold" style="font-size:1.08rem;">' + b.esc(row.nome_completo) + '</div>' +
            '<div class="text-xs muted mt-1">' + b.esc(b.fmtCrm(row.crm_key)) + ' · ' + b.esc(sec ? sec.nome : row.setor_id) + '</div>' +
          '</div>' +
          '<span class="badge ' + (released ? 'badge-green' : 'badge-amber') + '">' + (released ? 'Liberado para NF' : 'Em conferência') + '</span>' +
        '</div>' +
        '<div class="ind-report-rows">' + detailRows.join('') + '</div>' +
      '</div>';
  }

  /* ========================================================================
     5. Aba 3: Faturamento por Setor (+ Coordenação Médica)
     ======================================================================== */

  function summarizeRowDetails(r) {
    const c = r.closing;
    const parts = [];
    if (r.has_plantao) {
      const t6h = total6hFromObj(c);
      if (t6h > 0) parts.push(t6h + ' plantões (6h)');
    }
    (c.itens || []).forEach(it => {
      if (it.quantidade > 0) parts.push(it.quantidade + '× ' + it.nome);
    });
    if (round2(c.ajuste_valor) !== 0) {
      parts.push('Ajuste ' + fmtBRL(c.ajuste_valor));
    }
    return parts.length ? parts.join(' · ') : 'Sem produção lançada';
  }

  function buildBillingGroups(rows) {
    const b = B();
    const filtered = (rows || []).filter(r => {
      if (fin.billingStatus === 'LIBERADO_NF' && r.closing.status_nf !== 'LIBERADO_NF') return false;
      if (fin.billingHideZero && round2(r.closing.valor_total) === 0) return false;
      return true;
    });

    const orderedSectors = b.activeVisibleSectors().filter(s => fin.adminSector === 'ALL' || s.id === fin.adminSector);
    const groupMap = {};
    const groups = [];

    orderedSectors.forEach(s => {
      const g = { sector: s, items: [], subtotal: 0, releasedCount: 0 };
      groupMap[s.id] = g;
      groups.push(g);
    });

    filtered.forEach(r => {
      if (!groupMap[r.setor_id]) {
        const fallbackSec = b.getSector(r.setor_id) || { id: r.setor_id, nome: r.setor_id, nome_curto: r.setor_id, cor_hex: '#2563EB' };
        const g = { sector: fallbackSec, items: [], subtotal: 0, releasedCount: 0 };
        groupMap[r.setor_id] = g;
        groups.push(g);
      }
      const g = groupMap[r.setor_id];
      g.items.push(r);
      g.subtotal = round2(g.subtotal + (r.closing.valor_total || 0));
      if (r.closing.status_nf === 'LIBERADO_NF') g.releasedCount++;
    });

    const nonEmpty = groups.filter(g => g.items.length > 0);
    const coordFee = (fin.billingIncludeCoord && fin.adminSector === 'ALL') ? round2((fin.overview && fin.overview.coordinationFee) || 0) : 0;
    const sectorsTotal = nonEmpty.reduce((acc, g) => round2(acc + g.subtotal), 0);
    const grandTotal = round2(sectorsTotal + coordFee);
    const totalDoctors = nonEmpty.reduce((acc, g) => acc + g.items.length, 0);
    return { groups: nonEmpty, coordFee, grandTotal, totalDoctors };
  }

  function renderAdminBillingSummary(rows) {
    const b = B();
    const data = fin.overview;
    const container = b.$('finBillingSectorsContainer');
    if (!container) return;

    const { groups, coordFee, grandTotal, totalDoctors } = buildBillingGroups(rows);
    b.$('finBillingMonthTag').textContent = b.fmtMonthLabel(data.monthKey);
    b.$('finBillingGrandTotal').textContent = fmtBRL(grandTotal);
    b.$('finBillingGrandMeta').textContent =
      totalDoctors + ' médico(s) em ' + groups.length + ' setor(es)' +
      (coordFee > 0 ? ' + Coordenação Médica' : '') +
      (fin.billingStatus === 'LIBERADO_NF' ? ' · somente NFs liberadas' : '');

    if (!groups.length && coordFee <= 0) {
      container.innerHTML = '<div class="card">' + b.emptyHtml(
        'file-text',
        'Nenhum valor para listar com os filtros atuais',
        'Desmarque "Ocultar R$ 0,00" ou confira os valores na aba "Relatório Geral".'
      ) + '</div>';
      return;
    }

    const cards = groups.map(g => {
      const color = b.safeHex(g.sector.cor_hex);
      const trs = g.items.map(r => {
        const c = r.closing;
        const released = c.status_nf === 'LIBERADO_NF';
        return '<tr>' +
          '<td><div class="font-semibold">' + b.esc(r.nome_completo) + '</div><div class="crm-chip mt-1">' + b.esc(b.fmtCrm(r.crm_key)) + '</div></td>' +
          '<td class="text-xs muted">' + b.esc(summarizeRowDetails(r)) + '</td>' +
          '<td><span class="badge ' + (released ? 'badge-green' : 'badge-amber') + '">' + (released ? 'NF Liberada' : 'Em conferência') + '</span></td>' +
          '<td style="text-align:right;"><strong class="money-val">' + b.esc(fmtBRL(c.valor_total)) + '</strong></td>' +
        '</tr>';
      }).join('');

      return '<div class="billing-sector-card" style="border-top-color:' + b.esc(color) + ';">' +
        '<div class="billing-sector-head">' +
          '<div class="flex items-center gap-2">' +
            '<span class="sector-dot" style="background:' + b.esc(color) + ';"></span>' +
            '<div>' +
              '<div class="font-bold">' + b.esc(g.sector.nome) + '</div>' +
              '<div class="text-xs muted">' + g.items.length + ' médico(s) · ' + g.releasedCount + ' NF(s) liberada(s)</div>' +
            '</div>' +
          '</div>' +
          '<span class="badge" style="background:' + b.esc(color) + '1F;color:' + b.esc(color) + ';"><span class="money-val">' + b.esc(fmtBRL(g.subtotal)) + '</span></span>' +
        '</div>' +
        '<div class="table-wrap">' +
          '<table class="data-table">' +
            '<thead><tr><th>Médico / CRM</th><th>Produção Conferida</th><th>Status NF</th><th style="text-align:right;">Total a Pagar</th></tr></thead>' +
            '<tbody>' + trs + '</tbody>' +
          '</table>' +
        '</div>' +
        '<div class="billing-sector-foot">' +
          '<span>Subtotal — ' + b.esc(g.sector.nome_curto || g.sector.nome) + '</span>' +
          '<span class="money-val">' + b.esc(fmtBRL(g.subtotal)) + '</span>' +
        '</div>' +
      '</div>';
    });

    if (coordFee > 0) {
      cards.push(
        '<div class="billing-sector-card" style="border-top-color:#7C3AED;">' +
          '<div class="billing-sector-head">' +
            '<div class="flex items-center gap-2">' +
              '<span class="sector-dot" style="background:#7C3AED;"></span>' +
              '<div>' +
                '<div class="font-bold">Coordenação Médica</div>' +
                '<div class="text-xs muted">Honorários de coordenação (NF separada)</div>' +
              '</div>' +
            '</div>' +
            '<span class="badge badge-violet"><span class="money-val">' + b.esc(fmtBRL(coordFee)) + '</span></span>' +
          '</div>' +
          '<div class="billing-sector-foot">' +
            '<span>' + b.esc(b.state.user.nome_completo) + ' (' + b.esc(b.fmtCrm(b.state.user.crm_key)) + ')</span>' +
            '<span class="money-val">' + b.esc(fmtBRL(coordFee)) + '</span>' +
          '</div>' +
        '</div>'
      );
    }

    container.innerHTML = cards.join('');
  }

  async function handleCopyBillingReport() {
    const b = B();
    const data = fin.overview;
    if (!data) return;
    const rows = (data.coordClosings || []).filter(r => fin.adminSector === 'ALL' || r.setor_id === fin.adminSector);
    const { groups, coordFee, grandTotal } = buildBillingGroups(rows);
    if (!groups.length && coordFee <= 0) {
      b.showToast('Nenhum médico com valor disponível para copiar.', 'warning');
      return;
    }

    const lines = [
      'FECHAMENTO MENSAL PARA FATURAMENTO — ' + (b.state.config.app_name || 'PlantãoImagem'),
      'Serviço: ' + (b.state.config.hospital_nome || 'Diagnóstico por Imagem'),
      'Referência: ' + b.fmtMonthLabel(data.monthKey),
      ''
    ];

    groups.forEach(g => {
      lines.push('=== ' + g.sector.nome.toUpperCase() + ' ===');
      g.items.forEach(r => {
        const st = r.closing.status_nf === 'LIBERADO_NF' ? 'NF Liberada' : 'Em conferência';
        lines.push('• ' + r.nome_completo + ' (' + b.fmtCrm(r.crm_key) + ') — ' + fmtBRL(r.closing.valor_total) + ' [' + st + ']');
        lines.push('  ' + summarizeRowDetails(r));
      });
      lines.push('Subtotal ' + (g.sector.nome_curto || g.sector.nome) + ': ' + fmtBRL(g.subtotal));
      lines.push('');
    });

    if (coordFee > 0) {
      lines.push('=== COORDENAÇÃO MÉDICA ===');
      lines.push('• ' + b.state.user.nome_completo + ' (' + b.fmtCrm(b.state.user.crm_key) + ') — ' + fmtBRL(coordFee) + ' [NF separada]');
      lines.push('');
    }

    lines.push('TOTAL GERAL DO FECHAMENTO: ' + fmtBRL(grandTotal));

    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      b.showToast('Resumo por setor copiado para o faturamento!', 'success');
    } catch (_) {
      b.showToast('Não foi possível copiar automaticamente. Use Imprimir / PDF ou CSV.', 'warning');
    }
  }

  function handleExportBillingCsv() {
    const b = B();
    const data = fin.overview;
    if (!data) return;
    const rows = (data.coordClosings || []).filter(r => fin.adminSector === 'ALL' || r.setor_id === fin.adminSector);
    const { groups, coordFee, grandTotal } = buildBillingGroups(rows);
    if (!groups.length && coordFee <= 0) {
      b.showToast('Nenhum registro disponível para exportar.', 'warning');
      return;
    }

    const header = ['Competência', 'Setor', 'Médico', 'CRM', 'Produção Conferida', 'Status NF', 'Total a Pagar (R$)'];
    const lines = [header.join(';')];

    groups.forEach(g => {
      g.items.forEach(r => {
        lines.push([
          data.monthKey, g.sector.nome, r.nome_completo, b.fmtCrm(r.crm_key),
          summarizeRowDetails(r),
          r.closing.status_nf === 'LIBERADO_NF' ? 'LIBERADO PARA NF' : 'EM CONFERÊNCIA',
          round2(r.closing.valor_total).toFixed(2).replace('.', ',')
        ].map(csvCell).join(';'));
      });
      lines.push([
        data.monthKey, g.sector.nome, 'SUBTOTAL DO SETOR', '', g.items.length + ' médico(s)', '',
        round2(g.subtotal).toFixed(2).replace('.', ',')
      ].map(csvCell).join(';'));
    });

    if (coordFee > 0) {
      lines.push([
        data.monthKey, 'Coordenação Médica', b.state.user.nome_completo, b.fmtCrm(b.state.user.crm_key),
        'Honorários de Coordenação Médica (NF separada)', 'NF SEPARADA',
        round2(coordFee).toFixed(2).replace('.', ',')
      ].map(csvCell).join(';'));
    }

    lines.push([
      data.monthKey, 'GERAL', 'TOTAL GERAL A PAGAR', '', '', '',
      round2(grandTotal).toFixed(2).replace('.', ',')
    ].map(csvCell).join(';'));

    b.downloadBlob('\uFEFF' + lines.join('\r\n'), 'faturamento_por_setor_' + data.monthKey + '.csv', 'text/csv;charset=utf-8;');
    b.showToast('Planilha de faturamento por setor exportada!', 'success');
  }

  function handlePrintBillingReport() {
    const b = B();
    const data = fin.overview;
    if (!data) return;
    const rows = (data.coordClosings || []).filter(r => fin.adminSector === 'ALL' || r.setor_id === fin.adminSector);
    const { groups, coordFee, grandTotal, totalDoctors } = buildBillingGroups(rows);
    if (!groups.length && coordFee <= 0) {
      b.showToast('Nenhum médico disponível para imprimir.', 'warning');
      return;
    }

    const now = b.nowPartsSP();
    const sectionsHtml = groups.map(g => {
      const color = b.safeHex(g.sector.cor_hex);
      const trs = g.items.map(r => {
        const released = r.closing.status_nf === 'LIBERADO_NF';
        return '<tr>' +
          '<td><strong>' + b.esc(r.nome_completo) + '</strong><br><span style="font-size:7.5pt;color:#475569;">' + b.esc(b.fmtCrm(r.crm_key)) + '</span></td>' +
          '<td style="font-size:8pt;color:#334155;">' + b.esc(summarizeRowDetails(r)) + '</td>' +
          '<td style="font-size:8pt;">' + (released ? 'NF Liberada' : 'Em conferência') + '</td>' +
          '<td class="ps-stmt-num"><strong>' + b.esc(fmtBRL(r.closing.valor_total)) + '</strong></td>' +
        '</tr>';
      }).join('');

      return '<div class="ps-billing-sector">' +
        '<div class="ps-billing-sector-title" style="border-left-color:' + b.esc(color) + ';">' +
          '<span>' + b.esc(g.sector.nome) + ' (' + g.items.length + ' médico(s))</span>' +
          '<span>Subtotal: ' + b.esc(fmtBRL(g.subtotal)) + '</span>' +
        '</div>' +
        '<table class="ps-stmt-table" style="margin-top:0;">' +
          '<thead><tr><th>Médico / CRM</th><th>Produção Conferida</th><th>Status NF</th><th class="ps-stmt-num">Total a Pagar</th></tr></thead>' +
          '<tbody>' + trs + '</tbody>' +
        '</table>' +
      '</div>';
    });

    if (coordFee > 0) {
      sectionsHtml.push(
        '<div class="ps-billing-sector">' +
          '<div class="ps-billing-sector-title" style="border-left-color:#7C3AED;">' +
            '<span>Coordenação Médica (NF Separada)</span>' +
            '<span>' + b.esc(fmtBRL(coordFee)) + '</span>' +
          '</div>' +
          '<table class="ps-stmt-table" style="margin-top:0;">' +
            '<tbody><tr><td><strong>' + b.esc(b.state.user.nome_completo) + '</strong> · ' + b.esc(b.fmtCrm(b.state.user.crm_key)) + '</td><td class="ps-stmt-num"><strong>' + b.esc(fmtBRL(coordFee)) + '</strong></td></tr></tbody>' +
          '</table>' +
        '</div>'
      );
    }

    const area = b.$('printSheetArea');
    area.classList.add('print-statement');
    area.innerHTML =
      '<div class="ps-header">' +
        '<div>' +
          '<div class="ps-title">' + b.esc(b.state.config.app_name || 'PlantãoImagem') + ' — Fechamento para Faturamento</div>' +
          '<div class="ps-sub">' + b.esc(b.state.config.hospital_nome || 'Diagnóstico por Imagem') + ' · Referência ' + b.esc(b.fmtMonthLabel(data.monthKey)) + '</div>' +
        '</div>' +
        '<div class="ps-meta">' +
          '<div><strong>Coordenação:</strong> ' + b.esc(b.state.user.nome_completo) + '</div>' +
          '<div>' + totalDoctors + ' médico(s) em ' + groups.length + ' setor(es)</div>' +
          '<div>Emitido em ' + b.esc(b.fmtDateBR(now.date)) + ' às ' + b.esc(now.time) + '</div>' +
        '</div>' +
      '</div>' +
      sectionsHtml.join('') +
      '<div class="ps-stmt-total">' +
        '<span>TOTAL GERAL DO FECHAMENTO (' + b.esc(b.fmtMonthLabel(data.monthKey).toUpperCase()) + ')</span>' +
        '<span>' + b.esc(fmtBRL(grandTotal)) + '</span>' +
      '</div>';

    setTimeout(() => window.print(), 80);
  }

  /* ========================================================================
     6. Aba 4: Valores & Exames (Edição Simplificada Base + Lista de Exames)
     ======================================================================== */

  function renderAdminRatesTab() {
    const b = B();
    const allRates = (fin.overview && fin.overview.rateTable) || [];
    const secs = b.activeVisibleSectors().filter(s => fin.adminSector === 'ALL' || s.id === fin.adminSector);

    // 1. Cartões de Edição Rápida (Plantão 6h / Acionamento por setor + Coordenação Médica)
    const baseCards = secs.map(sec => {
      const secRates = allRates.filter(r => r.setor_id === sec.id);
      const plantaoItem = secRates.find(r => r.tipo === 'PLANTAO_6H');
      const acionItem = secRates.find(r => r.tipo === 'ACIONAMENTO');
      const isPlantaoSector = Boolean(plantaoItem) || (!acionItem && sec.id === 'RAD_USG');
      const baseType = isPlantaoSector ? 'PLANTAO_6H' : 'ACIONAMENTO';
      const curVal = isPlantaoSector ? (plantaoItem ? plantaoItem.valor : 0) : (acionItem ? acionItem.valor : 0);
      const color = b.safeHex(sec.cor_hex);

      return '<div class="base-rate-card" style="border-top-color:' + b.esc(color) + ';">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="badge" style="background:' + b.esc(color) + '1F;color:' + b.esc(color) + ';">' + b.esc(sec.nome_curto || sec.nome) + '</span>' +
          '<span class="badge ' + (isPlantaoSector ? 'badge-blue' : 'badge-violet') + '">' + (isPlantaoSector ? 'Plantão 6h' : 'Acionamento') + '</span>' +
        '</div>' +
        '<div class="text-sm font-bold">' + (isPlantaoSector ? 'Valor do Plantão (6h)' : 'Valor do Acionamento') + '</div>' +
        '<div class="text-xs muted">' +
          (isPlantaoSector
            ? 'Contabilizado automaticamente da escala (07h=1 · 13h=1 · 19h=2).'
            : 'Valor pago por ida ao hospital mediante acionamento.') +
        '</div>' +
        '<div class="base-rate-input-row">' +
          '<input type="text" inputmode="decimal" class="form-control form-control-sm mono base-rate-input" value="' + b.esc(fmtMoneyInput(curVal)) + '" placeholder="0,00" aria-label="Valor base">' +
          '<button type="button" class="btn btn-primary btn-sm" data-fin-action="save-base-rate" data-sector="' + b.esc(sec.id) + '" data-type="' + baseType + '">Salvar</button>' +
        '</div>' +
      '</div>';
    });

    // Cartão da Coordenação Médica (sempre visível em Valores & Exames)
    const coordFee = round2((fin.overview && fin.overview.coordinationFee) || 0);
    baseCards.push(
      '<div class="base-rate-card" style="border-top-color:#7C3AED;">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="badge badge-violet">Coordenação</span>' +
          '<span class="badge badge-slate">NF Separada</span>' +
        '</div>' +
        '<div class="text-sm font-bold">Valor da Coordenação Médica</div>' +
        '<div class="text-xs muted">Pode ser emitido em Nota Fiscal separada da produção individual.</div>' +
        '<div class="base-rate-input-row">' +
          '<input type="text" inputmode="decimal" id="coordFeeQuickInput" class="form-control form-control-sm mono" value="' + b.esc(fmtMoneyInput(coordFee)) + '" placeholder="0,00" aria-label="Valor Coordenação Médica">' +
          '<button type="button" class="btn btn-primary btn-sm" data-fin-action="save-coord-fee">Salvar</button>' +
        '</div>' +
      '</div>'
    );

    if (b.$('finBaseRatesGrid')) b.$('finBaseRatesGrid').innerHTML = baseCards.join('');

    // 2. Tipos de Exames & Condições (Exames extras, TVP, Vascular, Eco — Editáveis e Excluíveis)
    const examList = allRates.filter(r =>
      (fin.adminSector === 'ALL' || r.setor_id === fin.adminSector) &&
      r.tipo !== 'PLANTAO_6H' &&
      r.tipo !== 'ACIONAMENTO'
    );

    const grid = b.$('finRatesGrid');
    if (!examList.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;">' + b.emptyHtml('sliders-horizontal', 'Nenhum tipo de exame cadastrado neste setor', 'Clique em "Adicionar tipo de exame" para cadastrar TVP, Doppler, Ecocardiograma ou outras condições.') + '</div>';
      return;
    }

    grid.innerHTML = examList.map(r => {
      const sec = b.getSector(r.setor_id);
      const color = b.safeHex(sec ? sec.cor_hex : '#2563EB');
      const tm = RATE_TYPE_META[r.tipo] || RATE_TYPE_META.OUTRO;
      return '<div class="rate-card' + (r.ativo ? '' : ' rate-inactive') + '" style="border-top-color:' + b.esc(color) + ';">' +
        '<div class="flex items-center justify-between gap-2">' +
          '<span class="badge" style="background:' + b.esc(color) + '1F;color:' + b.esc(color) + ';">' + b.esc(sec ? sec.nome_curto : r.setor_id) + '</span>' +
          '<div class="flex items-center gap-1">' +
            '<span class="badge ' + tm.cls + '">' + b.esc(tm.label) + '</span>' +
            (!r.ativo ? '<span class="badge badge-slate">Inativo</span>' : '') +
          '</div>' +
        '</div>' +
        '<div class="font-bold" style="font-size:1.02rem;">' + b.esc(r.nome) + '</div>' +
        '<div class="rate-price money-val">' + b.esc(fmtBRL(r.valor)) + ' <span class="text-xs muted font-semibold">/ ' + b.esc(r.unidade || tm.unit) + '</span></div>' +
        (r.observacoes ? '<div class="text-xs muted">' + b.esc(r.observacoes) + '</div>' : '') +
        '<div class="flex justify-end gap-2 mt-1">' +
          '<button type="button" class="btn btn-danger-soft btn-sm" data-fin-action="delete-rate" data-id="' + b.esc(r.id) + '" title="Excluir tipo de exame"><i data-lucide="trash-2"></i>Excluir</button>' +
          '<button type="button" class="btn btn-secondary btn-sm" data-fin-action="edit-rate" data-id="' + b.esc(r.id) + '"><i data-lucide="pencil"></i>Editar</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }

  /* ========================================================================
     7. Modais: Novo/Editar Exame & Conferência/Fechamento do Médico
     ======================================================================== */

  function openRateModal(item) {
    const b = B();
    const editing = Boolean(item);
    b.$('rateItemModalTitle').textContent = editing ? 'Editar Exame / Condição' : 'Novo Exame / Condição';
    b.$('rateId').value = editing ? item.id : '';

    const secs = b.activeVisibleSectors();
    b.$('rateSector').innerHTML = secs.map(s => '<option value="' + b.esc(s.id) + '">' + b.esc(s.nome) + '</option>').join('');
    const defSec = editing ? item.setor_id : (fin.adminSector !== 'ALL' ? fin.adminSector : (secs[0] ? secs[0].id : ''));
    b.$('rateSector').value = defSec;

    b.$('rateType').value = editing ? item.tipo : 'EXAME_EXTRA';
    b.$('rateName').value = editing ? item.nome : '';
    b.$('rateValue').value = editing ? fmtMoneyInput(item.valor) : '';
    b.$('rateUnit').value = editing ? item.unidade : RATE_TYPE_META.EXAME_EXTRA.unit;
    b.$('rateOrder').value = editing ? String(item.ordem || 1) : '2';
    b.$('rateObs').value = editing ? (item.observacoes || '') : '';
    b.$('rateActive').checked = editing ? Boolean(item.ativo) : true;
    b.$('btnDeleteRateInModal').classList.toggle('hidden', !editing);
    if (b.$('rate12hPreview')) b.$('rate12hPreview').classList.add('hidden');

    b.openModal('rateItemModal');
  }

  function openClosingModal(sectorId, crmKey) {
    const b = B();
    const data = fin.overview;
    if (!data) return;
    const row = (data.coordClosings || []).find(r => r.setor_id === sectorId && r.crm_key === crmKey);
    if (!row) return;

    const c = row.closing;
    const sec = b.getSector(sectorId);
    const t6h = total6hFromObj(c);
    const auto6h = auto6hFromRow(row);

    b.$('closingModalTitle').textContent = 'Fechamento · ' + b.fmtMonthLabel(data.monthKey);
    b.$('clsMesRef').value = data.monthKey;
    b.$('clsSectorId').value = sectorId;
    b.$('clsCrmKey').value = crmKey;
    b.$('clsHasPlantao').value = row.has_plantao ? '1' : '0';

    b.$('clsDoctorName').textContent = row.nome_completo;
    if (b.$('clsDoctorCrm')) b.$('clsDoctorCrm').textContent = b.fmtCrm(crmKey);
    b.$('clsMetaLabel').textContent = (sec ? sec.nome : sectorId) + ' · Referência ' + b.fmtMonthLabel(data.monthKey);

    b.$('clsPlantaoSection').classList.toggle('hidden', !row.has_plantao);
    b.$('clsCalcPlantoesRow').classList.toggle('hidden', !row.has_plantao);
    if (row.has_plantao) {
      b.$('clsAutoCountHint').textContent = 'Contagem automática da escala: ' + auto6h + ' plantões (6h)';
      if (b.$('clsTotal6h')) b.$('clsTotal6h').value = String(t6h);
      b.$('clsVal6h').value = fmtMoneyInput(c.saved ? c.valor_unit_6h : row.valor_unit_6h_atual);
    }

    const sectorItems = (data.rateTable || []).filter(it => it.setor_id === sectorId && it.ativo && it.tipo !== 'PLANTAO_6H');
    const savedMap = {};
    (c.itens || []).forEach(it => { savedMap[it.item_id] = it; });

    const listEl = b.$('clsItemsList');
    if (!sectorItems.length) {
      listEl.innerHTML = '<div class="personal-control-note">Nenhum exame extra ou acionamento ativo cadastrado para este setor. Cadastre na aba "Valores &amp; Exames".</div>';
    } else {
      listEl.innerHTML = sectorItems.map(it => {
        const saved = savedMap[it.id];
        const qty = saved ? saved.quantidade : 0;
        const unitVal = saved ? saved.valor_unitario : it.valor;
        const tm = RATE_TYPE_META[it.tipo] || RATE_TYPE_META.OUTRO;
        return '<div class="closing-item-row" data-cls-item-id="' + b.esc(it.id) + '" data-cls-unit-val="' + unitVal + '">' +
          '<div style="min-width:0;">' +
            '<div class="font-semibold text-sm truncate">' + b.esc(it.nome) + '</div>' +
            '<div class="text-xs muted">' + b.esc(tm.label) + ' · <span class="mono">' + b.esc(fmtBRL(unitVal)) + '</span></div>' +
          '</div>' +
          '<input type="number" min="0" max="999" value="' + qty + '" class="form-control form-control-sm mono cls-item-qty" aria-label="Quantidade de ' + b.esc(it.nome) + '">' +
          '<div class="mono font-bold text-sm closing-item-sub" style="text-align:right;">' + b.esc(fmtBRL(round2(qty * unitVal))) + '</div>' +
        '</div>';
      }).join('');
    }

    b.$('clsAjusteValor').value = round2(c.ajuste_valor) !== 0 ? fmtMoneyInput(c.ajuste_valor) : '';
    b.$('clsAjusteMotivo').value = c.ajuste_motivo || '';
    b.$('clsObsCoord').value = c.observacoes_coord || '';
    b.$('clsLiberarNf').checked = c.status_nf === 'LIBERADO_NF';

    recalcClosingModal();
    b.openModal('closingModal');
  }

  function recalcClosingModal() {
    const b = B();
    const hasPlantao = b.$('clsHasPlantao').value === '1';
    let totalPlantoes = 0;
    if (hasPlantao) {
      const t6h = Math.max(0, parseInt((b.$('clsTotal6h') ? b.$('clsTotal6h').value : '0') || '0', 10) || 0);
      const v6 = Math.max(0, parseMoney(b.$('clsVal6h').value));
      totalPlantoes = round2(t6h * v6);
    }

    let totalItens = 0;
    document.querySelectorAll('#clsItemsList [data-cls-item-id]').forEach(rowEl => {
      const qty = Math.max(0, parseInt(rowEl.querySelector('.cls-item-qty').value || '0', 10) || 0);
      const unitVal = parseFloat(rowEl.dataset.clsUnitVal || '0') || 0;
      const sub = round2(qty * unitVal);
      totalItens = round2(totalItens + sub);
      rowEl.querySelector('.closing-item-sub').textContent = fmtBRL(sub);
    });

    const ajuste = round2(parseMoney(b.$('clsAjusteValor').value));
    const grand = round2(totalPlantoes + totalItens + ajuste);

    b.$('clsCalcPlantoes').textContent = fmtBRL(totalPlantoes);
    b.$('clsCalcItens').textContent = fmtBRL(totalItens);
    b.$('clsCalcAjuste').textContent = fmtBRL(ajuste);
    b.$('clsCalcGrandTotal').textContent = fmtBRL(grand);
  }

  /* ========================================================================
     8. Handlers de Escrita (Servidor)
     ======================================================================== */

  async function handleSaveBaseRate(btn) {
    const b = B();
    const card = btn.closest('.base-rate-card');
    const input = card ? card.querySelector('.base-rate-input') : null;
    if (!input) return;
    b.setBtnBusy(btn, true, '...');
    try {
      const res = await b.callServer('apiSaveBaseRate', b.state.token, {
        setor_id: btn.dataset.sector,
        tipo: btn.dataset.type,
        valor: parseMoney(input.value)
      });
      b.showToast(res.message || 'Valor atualizado!', 'success');
      await loadFinanceAdmin();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setBtnBusy(btn, false);
    }
  }

  async function handleSaveCoordFee(btn) {
    const b = B();
    const input = b.$('coordFeeQuickInput');
    if (!input) return;
    b.setBtnBusy(btn, true, '...');
    try {
      const res = await b.callServer('apiSaveCoordinationFee', b.state.token, parseMoney(input.value));
      b.showToast(res.message || 'Valor da Coordenação salvo!', 'success');
      await loadFinanceAdmin();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setBtnBusy(btn, false);
    }
  }

  async function handlePersonalControlSubmit(ev) {
    ev.preventDefault();
    const b = B();
    const btn = b.$('btnSavePersonalControl');
    b.setBtnBusy(btn, true, 'Salvando...');
    try {
      const res = await b.callServer('apiSavePersonalControl', b.state.token, {
        data: b.$('pcDate').value,
        item_id: b.$('pcItem').value,
        quantidade: b.$('pcQty').value,
        observacoes: b.$('pcObs').value.trim()
      });
      b.$('pcQty').value = '1';
      b.$('pcObs').value = '';
      b.showToast(res.message || 'Anotação salva.', 'success');
      await loadMyFinance();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setBtnBusy(btn, false);
    }
  }

  async function handleDeletePersonalEntry(entryId) {
    const b = B();
    b.setSyncing(true, 'Removendo...');
    try {
      await b.callServer('apiDeletePersonalControl', b.state.token, entryId);
      b.showToast('Anotação removida.', 'info');
      await loadMyFinance();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setSyncing(false);
    }
  }

  async function handleRateItemSubmit(ev) {
    ev.preventDefault();
    const b = B();
    const btn = b.$('btnSubmitRateItem');
    b.setBtnBusy(btn, true, 'Salvando...');
    try {
      const res = await b.callServer('apiSaveRateItem', b.state.token, {
        id: b.$('rateId').value || undefined,
        setor_id: b.$('rateSector').value,
        tipo: b.$('rateType').value,
        nome: b.$('rateName').value.trim(),
        valor: parseMoney(b.$('rateValue').value),
        unidade: b.$('rateUnit').value.trim(),
        ordem: b.$('rateOrder').value,
        observacoes: b.$('rateObs').value.trim(),
        ativo: b.$('rateActive').checked
      });
      b.closeModal('rateItemModal');
      b.showToast(res.message || 'Valor salvo!', 'success');
      await loadFinanceAdmin();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setBtnBusy(btn, false);
    }
  }

  function confirmDeleteRate(itemId) {
    const b = B();
    const item = (fin.overview && fin.overview.rateTable || []).find(r => r.id === itemId);
    b.openConfirm({
      title: 'Excluir tipo de exame / condição',
      message: 'Deseja excluir "' + (item ? item.nome : 'este item') + '" da tabela de valores? Fechamentos já salvos em meses anteriores permanecem preservados.',
      okText: 'Excluir item',
      okClass: 'btn-danger',
      onConfirm: async () => {
        b.setSyncing(true, 'Excluindo...');
        try {
          await b.callServer('apiDeleteRateItem', b.state.token, itemId);
          b.closeModal('rateItemModal');
          b.showToast('Item excluído da tabela.', 'info');
          await loadFinanceAdmin();
        } catch (err) {
          b.handleServerError(err);
        } finally {
          b.setSyncing(false);
        }
      }
    });
  }

  async function handleClosingSubmit(ev) {
    ev.preventDefault();
    const b = B();
    const btn = b.$('btnSubmitClosing');

    const itens = [];
    document.querySelectorAll('#clsItemsList [data-cls-item-id]').forEach(rowEl => {
      const qty = Math.max(0, parseInt(rowEl.querySelector('.cls-item-qty').value || '0', 10) || 0);
      if (qty > 0) {
        itens.push({
          item_id: rowEl.dataset.clsItemId,
          quantidade: qty,
          valor_unitario: parseFloat(rowEl.dataset.clsUnitVal || '0') || 0
        });
      }
    });

    const hasPlantao = b.$('clsHasPlantao').value === '1';
    const payload = {
      mes_ref: b.$('clsMesRef').value,
      setor_id: b.$('clsSectorId').value,
      crm_key: b.$('clsCrmKey').value,
      total_plantoes_6h: hasPlantao ? (b.$('clsTotal6h') ? b.$('clsTotal6h').value : '0') : 0,
      valor_unit_6h: hasPlantao ? parseMoney(b.$('clsVal6h').value) : 0,
      itens: itens,
      ajuste_valor: parseMoney(b.$('clsAjusteValor').value),
      ajuste_motivo: b.$('clsAjusteMotivo').value.trim(),
      observacoes_coord: b.$('clsObsCoord').value.trim(),
      liberar_nf: b.$('clsLiberarNf').checked
    };

    b.setBtnBusy(btn, true, 'Salvando...');
    try {
      const res = await b.callServer('apiSaveMonthlyClosing', b.state.token, payload);
      b.closeModal('closingModal');
      b.showToast(res.message || 'Fechamento salvo!', 'success');
      await loadFinanceAdmin();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setBtnBusy(btn, false);
    }
  }

  async function handleQuickToggleNf(sectorId, crmKey, release) {
    const b = B();
    b.setSyncing(true, release ? 'Liberando Nota Fiscal...' : 'Bloqueando Nota Fiscal...');
    try {
      const res = await b.callServer('apiSetClosingNfStatus', b.state.token, {
        mes_ref: b.state.monthKey,
        setor_id: sectorId,
        crm_key: crmKey,
        release: release
      });
      b.showToast(res.message || 'Status atualizado.', release ? 'success' : 'info');
      await loadFinanceAdmin();
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setSyncing(false);
    }
  }

  async function handleExportFinanceCsv() {
    const b = B();
    b.setSyncing(true, 'Gerando relatório CSV...');
    try {
      const res = await b.callServer('apiExportFinanceCsv', b.state.token, b.state.monthKey, fin.adminSector);
      b.downloadBlob(res.csvContent, res.filename, 'text/csv;charset=utf-8;');
      b.showToast('Relatório financeiro exportado!', 'success');
    } catch (err) {
      b.handleServerError(err);
    } finally {
      b.setSyncing(false);
    }
  }

  /* ========================================================================
     9. Inicialização & Bindings
     ======================================================================== */

  function ensureInit() {
    if (fin.initialized) return;
    const b = B();
    if (!b) return;
    fin.initialized = true;

    ensureViewSectionsMounted();
    fin.coordSeparateNf = b.readStore(COORD_SEP_NF_KEY, '1') !== '0';
    applyPrivacyState(b.readStore(PRIVACY_KEY, '0') === '1');

    // View Meus Valores
    if (b.$('btnToggleFinPrivacy')) b.$('btnToggleFinPrivacy').addEventListener('click', togglePrivacy);
    if (b.$('btnCopyNfSummary')) b.$('btnCopyNfSummary').addEventListener('click', handleCopyNfSummary);
    if (b.$('btnPrintMyStatement')) b.$('btnPrintMyStatement').addEventListener('click', handlePrintMyStatement);
    if (b.$('personalControlForm')) b.$('personalControlForm').addEventListener('submit', handlePersonalControlSubmit);

    if (b.$('myCoordSeparateNf')) {
      b.$('myCoordSeparateNf').addEventListener('change', ev => {
        fin.coordSeparateNf = ev.target.checked;
        b.writeStore(COORD_SEP_NF_KEY, fin.coordSeparateNf ? '1' : '0');
        renderMyFinance();
      });
    }
    if (b.$('btnCopyCoordNf')) b.$('btnCopyCoordNf').addEventListener('click', handleCopyCoordNf);
    if (b.$('btnPrintCoordNf')) b.$('btnPrintCoordNf').addEventListener('click', handlePrintCoordNf);

    // View Valores & Fechamento (Coordenação)
    if (b.$('btnNewRateItem')) b.$('btnNewRateItem').addEventListener('click', () => openRateModal(null));
    if (b.$('btnNewExamRateInline')) b.$('btnNewExamRateInline').addEventListener('click', () => openRateModal(null));
    if (b.$('btnExportFinanceCsv')) b.$('btnExportFinanceCsv').addEventListener('click', handleExportFinanceCsv);

    if (b.$('finAdminSectorTabs')) {
      b.$('finAdminSectorTabs').addEventListener('click', ev => {
        const btn = ev.target.closest('[data-fin-admin-sector]');
        if (!btn) return;
        fin.adminSector = btn.dataset.finAdminSector;
        renderFinanceAdmin();
      });
    }

    if (b.$('finAdminTabSeg')) {
      b.$('finAdminTabSeg').addEventListener('click', ev => {
        const btn = ev.target.closest('[data-fin-admin-tab]');
        if (!btn) return;
        fin.adminTab = btn.dataset.finAdminTab;
        renderFinanceAdmin();
      });
    }

    if (b.$('finClosingSearch')) {
      b.$('finClosingSearch').addEventListener('input', ev => {
        fin.closingSearch = ev.target.value;
        renderFinanceAdmin();
      });
    }

    if (b.$('finClosingStatusFilter')) {
      b.$('finClosingStatusFilter').addEventListener('change', ev => {
        fin.closingStatus = ev.target.value;
        renderFinanceAdmin();
      });
    }

    // Relatório Individual (seletor de médico)
    if (b.$('finIndDoctorSelect')) {
      b.$('finIndDoctorSelect').addEventListener('change', ev => {
        fin.selectedIndKey = ev.target.value;
        renderFinanceAdmin();
      });
    }

    // Faturamento
    if (b.$('finBillingStatusFilter')) {
      b.$('finBillingStatusFilter').addEventListener('change', ev => {
        fin.billingStatus = ev.target.value;
        renderFinanceAdmin();
      });
    }
    if (b.$('finBillingHideZero')) {
      b.$('finBillingHideZero').addEventListener('change', ev => {
        fin.billingHideZero = ev.target.checked;
        renderFinanceAdmin();
      });
    }
    if (b.$('finBillingIncludeCoord')) {
      b.$('finBillingIncludeCoord').addEventListener('change', ev => {
        fin.billingIncludeCoord = ev.target.checked;
        renderFinanceAdmin();
      });
    }
    if (b.$('btnCopyBillingReport')) b.$('btnCopyBillingReport').addEventListener('click', handleCopyBillingReport);
    if (b.$('btnExportBillingCsv')) b.$('btnExportBillingCsv').addEventListener('click', handleExportBillingCsv);
    if (b.$('btnPrintBillingReport')) b.$('btnPrintBillingReport').addEventListener('click', handlePrintBillingReport);

    // Modal de Exames / Condições
    if (b.$('rateType')) {
      b.$('rateType').addEventListener('change', ev => {
        const tm = RATE_TYPE_META[ev.target.value];
        if (tm && !b.$('rateId').value) b.$('rateUnit').value = tm.unit;
      });
    }
    if (b.$('rateItemForm')) b.$('rateItemForm').addEventListener('submit', handleRateItemSubmit);
    if (b.$('btnDeleteRateInModal')) {
      b.$('btnDeleteRateInModal').addEventListener('click', () => {
        const id = b.$('rateId').value;
        if (id) confirmDeleteRate(id);
      });
    }

    // Modal de Fechamento do Médico
    if (b.$('closingForm')) {
      b.$('closingForm').addEventListener('submit', handleClosingSubmit);
      ['clsTotal6h', 'clsVal6h', 'clsAjusteValor'].forEach(id => {
        if (b.$(id)) b.$(id).addEventListener('input', recalcClosingModal);
      });
      b.$('clsItemsList').addEventListener('input', ev => {
        if (ev.target.classList.contains('cls-item-qty')) recalcClosingModal();
      });
    }

    // Delegação global de cliques financeiros
    document.addEventListener('click', async ev => {
      const privBtn = ev.target.closest('[data-action="toggle-fin-privacy"]');
      if (privBtn) {
        togglePrivacy();
        return;
      }

      const el = ev.target.closest('[data-fin-action]');
      if (!el) return;
      const act = el.dataset.finAction;

      if (act === 'delete-personal') {
        handleDeletePersonalEntry(el.dataset.id);
      } else if (act === 'save-base-rate') {
        handleSaveBaseRate(el);
      } else if (act === 'save-coord-fee') {
        handleSaveCoordFee(el);
      } else if (act === 'edit-rate') {
        const item = (fin.overview && fin.overview.rateTable || []).find(r => r.id === el.dataset.id);
        if (item) openRateModal(item);
      } else if (act === 'delete-rate') {
        confirmDeleteRate(el.dataset.id);
      } else if (act === 'open-closing') {
        openClosingModal(el.dataset.sector, el.dataset.crm);
      } else if (act === 'toggle-nf') {
        handleQuickToggleNf(el.dataset.sector, el.dataset.crm, el.dataset.release === '1');
      } else if (act === 'view-individual') {
        fin.selectedIndKey = el.dataset.sector + '|' + el.dataset.crm;
        fin.adminTab = 'INDIVIDUAL';
        renderFinanceAdmin();
      } else if (act === 'copy-ind-nf' || act === 'print-ind-nf') {
        const row = (fin.overview && fin.overview.coordClosings || []).find(r => r.setor_id === el.dataset.sector && r.crm_key === el.dataset.crm);
        if (!row) return;
        const c = row.closing;
        const params = {
          doctorName: row.nome_completo,
          crmKey: row.crm_key,
          sectorId: row.setor_id,
          mesRef: fin.overview.monthKey,
          hasPlantao: row.has_plantao,
          total6h: total6hFromObj(c),
          val6h: c.valor_unit_6h,
          totalPlantoes: c.total_plantoes,
          itens: c.itens,
          ajusteValor: c.ajuste_valor,
          ajusteMotivo: c.ajuste_motivo,
          valorTotal: c.valor_total,
          statusNf: c.status_nf,
          liberadoEm: c.liberado_em,
          obsCoord: c.observacoes_coord,
          extraCoordFee: 0
        };
        if (act === 'copy-ind-nf') {
          try {
            await navigator.clipboard.writeText(buildIndividualNfText(params));
            b.showToast('Relatório individual de ' + row.nome_completo + ' copiado!', 'success');
          } catch (_) {
            b.showToast('Não foi possível copiar automaticamente.', 'warning');
          }
        } else {
          printIndividualStatementHtml(params);
        }
      }
    });
  }

  window.PlantaoFinance = {
    loadMyFinance: loadMyFinance,
    loadFinanceAdmin: loadFinanceAdmin,
    togglePrivacy: togglePrivacy
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureInit);
  } else {
    ensureInit();
  }
})();
