(() => {
  "use strict";

  const dataset = window.BPF_DATA || { meta: {}, registros: [] };
  const STORAGE_KEY = "BPF_ADMIN_PREVIEW_V1";
  const canEditProvisioning = ["admin", "local"].includes(window.BPF_MODE);
  const rawRecords = Array.isArray(dataset.registros) ? dataset.registros : [];
  const rawCompletedHistory = Array.isArray(dataset.historicoConcluidos)
    ? dataset.historicoConcluidos
    : rawRecords.filter((record) => record.dataEntradaFisica);
  const hoje = inicioDoDia(new Date());
  const formatadorNumero = new Intl.NumberFormat("pt-BR");
  const formatadorMoeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const formatadorMoedaDetalhe = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });

  const STATUS = {
    RECEBIDO: "FUP CONCLUÍDO – RECEBIDO",
    SEM_PEDIDO: "FORA DO FUP – SEM PEDIDO",
    SEM_PREVISAO: "FUP – SEM PREVISÃO",
    VENCIDO: "FUP – PREVISÃO VENCIDA",
    CRITICO: "FUP CRÍTICO – ENTREGA APÓS DATA PLANEJADA",
    SETE_DIAS: "FUP – ENTREGA EM ATÉ 7 DIAS",
    NO_PRAZO: "FUP – NO PRAZO",
  };

  const statusPrioridade = new Map([
    [STATUS.CRITICO, 7],
    [STATUS.VENCIDO, 6],
    [STATUS.SEM_PREVISAO, 5],
    [STATUS.SEM_PEDIDO, 4],
    [STATUS.SETE_DIAS, 3],
    [STATUS.NO_PRAZO, 2],
    [STATUS.RECEBIDO, 1],
  ]);

  const state = {
    view: "dashboard",
    month: "todos",
    supplier: "todos",
    status: "todos",
    deliveryDays: 0,
    demandPage: 1,
    demandPageSize: 15,
    historyPage: 1,
    historyPageSize: 20,
    financeMonth: "todos",
    provisioningPage: 1,
    provisioningPageSize: 15,
  };

  const records = rawRecords.map((record, index) => {
    const status = calcularStatus(record);
    return {
      ...record,
      _id: index + 1,
      status,
      diasAtraso: calcularDiasAtraso(record),
      valorMapeado: obterValor(record),
    };
  });

  const completedHistory = rawCompletedHistory
    .filter((record) => record && record.dataEntradaFisica)
    .map((record, index) => ({
      ...record,
      _historyId: index + 1,
      status: STATUS.RECEBIDO,
      diasAtraso: 0,
      valorMapeado: obterValor(record),
    }))
    .sort((a, b) => {
      const dateA = parseDate(a.dataEntradaFisica)?.getTime() || 0;
      const dateB = parseDate(b.dataEntradaFisica)?.getTime() || 0;
      return dateB - dateA || String(b.ordem || "").localeCompare(String(a.ordem || ""), "pt-BR", { numeric: true });
    });

  const elements = {
    pageTitle: document.getElementById("pageTitle"),
    pageSubtitle: document.getElementById("pageSubtitle"),
    lastUpdate: document.getElementById("lastUpdate"),
    monthFilter: document.getElementById("monthFilter"),
    supplierFilter: document.getElementById("supplierFilter"),
    statusFilter: document.getElementById("statusFilter"),
    kpiGrid: document.getElementById("kpiGrid"),
    funnelChart: document.getElementById("funnelChart"),
    leadTimeChart: document.getElementById("leadTimeChart"),
    leadTotal: document.getElementById("leadTotal"),
    otifGauge: document.getElementById("otifGauge"),
    otifValue: document.getElementById("otifValue"),
    otifDetail: document.getElementById("otifDetail"),
    supplierDelayTable: document.getElementById("supplierDelayTable"),
    supplierDelaySummary: document.getElementById("supplierDelaySummary"),
    insightGrid: document.getElementById("insightGrid"),
    historyBadge: document.getElementById("historyBadge"),
    historyKpis: document.getElementById("historyKpis"),
    provisioningBadge: document.getElementById("provisioningBadge"),
    provisioningKpis: document.getElementById("provisioningKpis"),
    financeMonthFilter: document.getElementById("financeMonthFilter"),
    financeFilterSummary: document.getElementById("financeFilterSummary"),
    monthlyFinanceTitle: document.getElementById("monthlyFinanceTitle"),
  };

  function inicioDoDia(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function parseDate(value) {
    if (!value) return null;
    if (value instanceof Date && !Number.isNaN(value.getTime())) return inicioDoDia(value);
    const text = String(value).trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T12:00:00` : text;
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? null : inicioDoDia(parsed);
  }

  function formatDate(value) {
    const date = parseDate(value);
    return date ? new Intl.DateTimeFormat("pt-BR").format(date) : "—";
  }

  function formatDateShort(value) {
    const date = parseDate(value);
    return date ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit" }).format(date) : "—";
  }

  function formatDateTime(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  }

  function diffDays(later, earlier) {
    const a = parseDate(later);
    const b = parseDate(earlier);
    if (!a || !b) return null;
    return Math.round((a - b) / 86400000);
  }

  function monthKey(value) {
    const date = parseDate(value);
    if (!date) return "";
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function monthLabel(key) {
    if (!/^\d{4}-\d{2}$/.test(key)) return key;
    const [year, month] = key.split("-").map(Number);
    const label = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
    return label.charAt(0).toUpperCase() + label.slice(1);
  }

  function normalize(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function shortText(value, max = 30) {
    const text = String(value || "Sem informação").trim();
    return text.length > max ? `${text.slice(0, max - 1)}…` : text;
  }

  function unique(values) {
    return [...new Set(values.filter(Boolean))];
  }

  function average(values) {
    const valid = values.map(Number).filter((value) => Number.isFinite(value));
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : 0;
  }

  function sum(values) {
    return values.reduce((total, value) => total + (Number(value) || 0), 0);
  }

  function obterValor(record) {
    const total = Number(record.valorTotalPedido) || 0;
    const item = Number(record.valorItemPedido) || 0;
    const rc = Number(record.valorRC) || 0;
    return total || item || rc;
  }

  function calcularStatus(record) {
    const entrada = parseDate(record.dataEntradaFisica);
    const pedido = String(record.pedido || "").trim();
    const remessa = parseDate(record.dataRemessaPrevista);
    const necessidade = parseDate(record.dataNecessidade);

    if (entrada) return STATUS.RECEBIDO;
    if (!pedido) return STATUS.SEM_PEDIDO;
    if (!remessa) return STATUS.SEM_PREVISAO;
    if (necessidade && remessa > necessidade) return STATUS.CRITICO;
    if (remessa < hoje) return STATUS.VENCIDO;
    const dias = diffDays(remessa, hoje);
    if (dias !== null && dias <= 7) return STATUS.SETE_DIAS;
    return STATUS.NO_PRAZO;
  }

  function calcularDiasAtraso(record) {
    const remessa = parseDate(record.dataRemessaPrevista);
    if (!remessa) return 0;
    const entrada = parseDate(record.dataEntradaFisica);
    if (entrada) return Math.max(0, diffDays(entrada, remessa) || 0);
    return Math.max(0, diffDays(hoje, remessa) || 0);
  }

  function statusClass(status) {
    if (status === STATUS.RECEBIDO) return "status-recebido";
    if (status === STATUS.SEM_PEDIDO) return "status-sem-pedido";
    if (status === STATUS.SEM_PREVISAO) return "status-sem-previsao";
    if (status === STATUS.VENCIDO) return "status-vencido";
    if (status === STATUS.CRITICO) return "status-critico";
    if (status === STATUS.SETE_DIAS) return "status-sete-dias";
    return "status-no-prazo";
  }

  function statusShort(status) {
    const map = {
      [STATUS.RECEBIDO]: "Recebido",
      [STATUS.SEM_PEDIDO]: "Sem pedido",
      [STATUS.SEM_PREVISAO]: "Sem previsão",
      [STATUS.VENCIDO]: "Previsão vencida",
      [STATUS.CRITICO]: "Entrega crítica",
      [STATUS.SETE_DIAS]: "Até 7 dias",
      [STATUS.NO_PRAZO]: "No prazo",
    };
    return map[status] || status;
  }

  function statusPill(status) {
    return `<span class="status-pill ${statusClass(status)}" title="${escapeHtml(status)}">${escapeHtml(statusShort(status))}</span>`;
  }

  function provisioningStatus(record) {
    const required = Number(record.qtdRequisitada) || 0;
    const separated = Number(record.qtdSeparada) || 0;
    if (separated <= 0) return "Não separado";
    if (required > 0 && separated < required) return "Parcial";
    return "Separado";
  }

  function provisioningPill(status) {
    const css = status === "Separado"
      ? "provisioning-separated"
      : status === "Parcial"
        ? "provisioning-partial"
        : "provisioning-pending";
    return `<span class="status-pill ${css}">${escapeHtml(status)}</span>`;
  }

  function persistProvisioning() {
    const cleanRecords = records.map((record) => {
      const { _id, status, diasAtraso, valorMapeado, ...clean } = record;
      return clean;
    });
    const provisioned = cleanRecords.filter((record) => provisioningStatus(record) === "Separado").length;
    const partial = cleanRecords.filter((record) => provisioningStatus(record) === "Parcial").length;
    dataset.registros = cleanRecords;
    dataset.meta = {
      ...(dataset.meta || {}),
      geradoEm: new Date().toISOString(),
      origemGeracao: "Edição do aprovisionamento no painel",
      aprovisionamento: {
        totalMateriais: cleanRecords.length,
        separados: provisioned,
        parciais: partial,
        naoSeparados: cleanRecords.length - provisioned - partial,
        regra: "Quantidade separada comparada à quantidade requisitada",
      },
    };
    window.BPF_DATA = dataset;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(dataset));
  }

  function supplierName(record) {
    const supplier = String(record.fornecedor || "").trim();
    return supplier && normalize(supplier) !== "nao encontrado" ? supplier : "Fornecedor não identificado";
  }

  function financialKey(record) {
    return [record.pedido || record.requisicao || record.ordem, record.itemPedido || record.material].join("|");
  }

  function financialTotal(list) {
    const map = new Map();
    list.forEach((record) => {
      const key = financialKey(record);
      const value = Number(record.valorMapeado) || 0;
      if (!map.has(key) || value > map.get(key)) map.set(key, value);
    });
    return sum([...map.values()]);
  }

  function groupByOrder(list) {
    const groups = new Map();
    list.forEach((record) => {
      const key = record.ordem || `SEM-ORDEM-${record._id}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    });
    return groups;
  }

  function aggregateOrder(order, items) {
    const pickDate = (field, mode = "min") => {
      const values = items.map((item) => parseDate(item[field])).filter(Boolean).sort((a, b) => a - b);
      if (!values.length) return null;
      return mode === "max" ? values[values.length - 1] : values[0];
    };
    const statuses = items.map((item) => item.status).sort((a, b) => (statusPrioridade.get(b) || 0) - (statusPrioridade.get(a) || 0));
    const primary = [...items].sort((a, b) => b.diasAtraso - a.diasAtraso)[0] || items[0];
    return {
      order,
      items,
      primary,
      description: primary?.descricaoOrdem || "",
      supplier: supplierName(primary || {}),
      status: statuses[0] || STATUS.NO_PRAZO,
      delay: Math.max(...items.map((item) => item.diasAtraso || 0), 0),
      rc: pickDate("dataLiberacaoRC", "min"),
      pc: pickDate("dataCriacaoPC", "min"),
      remessa: pickDate("dataRemessaPrevista", "max"),
      entrada: pickDate("dataEntradaFisica", "max"),
      sap: pickDate("dataLancamentoSAP", "max"),
      necessidade: pickDate("dataNecessidade", "min"),
      hasPedido: items.some((item) => item.pedido),
      hasNF: items.some((item) => item.notaFiscal),
      value: financialTotal(items),
    };
  }

  function orderList(list) {
    return [...groupByOrder(list).entries()].map(([order, items]) => aggregateOrder(order, items));
  }

  function receiptState(order) {
    const totalItems = order.items.length;
    const receivedItems = order.items.filter(
      (item) => Boolean(parseDate(item.dataEntradaFisica))
    ).length;

    if (receivedItems === 0) return "none";
    if (receivedItems === totalItems) return "full";
    return "partial";
  }

  function receiptCounts(orders) {
    return orders.reduce(
      (counts, order) => {
        const stateName = receiptState(order);
        counts[stateName] += 1;
        return counts;
      },
      { full: 0, partial: 0, none: 0 }
    );
  }


  function getFilteredRecords() {
    return records.filter((record) => {
      if (state.month !== "todos" && monthKey(record.dataNecessidade) !== state.month) return false;
      if (state.supplier !== "todos" && supplierName(record) !== state.supplier) return false;
      if (state.status !== "todos" && record.status !== state.status) return false;
      return true;
    });
  }

  function fillSelect(select, values, formatter = (value) => value) {
    if (!select) return;
    const current = select.value;
    select.querySelectorAll("option:not(:first-child)").forEach((option) => option.remove());
    values.forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = formatter(value);
      select.appendChild(option);
    });
    if ([...select.options].some((option) => option.value === current)) select.value = current;
  }

  function initializeFilters() {
    const months = unique(records.map((record) => monthKey(record.dataNecessidade))).sort();
    const suppliers = unique(records.map(supplierName)).sort((a, b) => a.localeCompare(b, "pt-BR"));
    const statuses = unique(records.map((record) => record.status)).sort((a, b) => (statusPrioridade.get(b) || 0) - (statusPrioridade.get(a) || 0));

    fillSelect(elements.monthFilter, months, monthLabel);
    fillSelect(elements.financeMonthFilter, months, monthLabel);
    fillSelect(elements.supplierFilter, suppliers);
    fillSelect(elements.statusFilter, statuses, statusShort);
    fillSelect(document.getElementById("demandStatusFilter"), statuses, statusShort);
    fillSelect(document.getElementById("demandSupplierFilter"), suppliers);
  }

  function initializeHistoryFilters() {
    const months = unique(
      completedHistory.map((record) => monthKey(record.dataEntradaFisica))
    ).sort().reverse();

    const locations = unique(
      completedHistory.map((record) => String(record.localInstalacao || "").trim())
    ).sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));

    fillSelect(document.getElementById("historyMonthFilter"), months, monthLabel);
    fillSelect(document.getElementById("historyLocationFilter"), locations);
  }

  function renderDashboard() {
    const filtered = getFilteredRecords();
    const orders = orderList(filtered);
    renderKpis(filtered, orders);
    renderFunnel(orders);
    renderLeadTime(filtered);
    renderOtif(filtered);
    renderSupplierDelays(filtered);
    renderInsights(filtered, orders);
  }

  function renderKpis(filtered, orders) {
    const totalOrders = orders.length;
    const withOrder = orders.filter((order) => order.hasPedido).length;
    const withoutOrder = orders.filter((order) => !order.hasPedido).length;
    const receivedMaterials = filtered.filter(
      (record) => Boolean(parseDate(record.dataEntradaFisica))
    ).length;
    const pendingMaterials = filtered.length - receivedMaterials;

    const data = [
      {
        label: "Total de ordens",
        value: totalOrders,
        icon: "i-order",
        className: "",
        foot: "Ordens únicas",
        detail: `${formatadorNumero.format(filtered.length)} materiais`,
      },
      {
        label: "Ordens com pedido",
        value: withOrder,
        icon: "i-cart",
        className: "success",
        foot: percentual(withOrder, totalOrders),
        detail: "Pelo menos um pedido",
      },
      {
        label: "Ordens sem pedido",
        value: withoutOrder,
        icon: "i-invoice",
        className: "warning",
        foot: percentual(withoutOrder, totalOrders),
        detail: "Nenhum pedido",
      },
      {
        label: "Materiais recebidos",
        value: receivedMaterials,
        icon: "i-truck",
        className: "success",
        foot: percentual(receivedMaterials, filtered.length),
        detail: "Data Entrada Física SAP (BASE)",
      },
      {
        label: "Materiais não recebidos",
        value: pendingMaterials,
        icon: "i-clock",
        className: "warning",
        foot: percentual(pendingMaterials, filtered.length),
        detail: "Sem Data Entrada Física SAP",
      },
    ];

    elements.kpiGrid.innerHTML = data.map((item) => `
      <article class="kpi-card ${item.className}">
        <div class="kpi-icon"><svg><use href="#${item.icon}"></use></svg></div>
        <div class="kpi-copy">
          <span class="kpi-label">${escapeHtml(item.label)}</span>
          <strong class="kpi-value">${formatadorNumero.format(item.value)}</strong>
        </div>
        <div class="kpi-foot">
          <strong>${escapeHtml(item.foot)}</strong>
          <span>${escapeHtml(item.detail)}</span>
        </div>
      </article>
    `).join("");
  }

  function percentual(value, total) {
    return total ? `${(value / total * 100).toFixed(1).replace(".", ",")}% do total` : "0% do total";
  }

  function renderFunnel(orders) {
    const stages = [
      ["Liberação RC", orders.filter((order) => order.rc).length],
      ["Criação PC", orders.filter((order) => order.pc).length],
      ["Remessa", orders.filter((order) => order.remessa).length],
      ["Entrada física", orders.filter((order) => order.entrada).length],
      ["Lançamento SAP", orders.filter((order) => order.sap).length],
    ];
    const max = Math.max(stages[0]?.[1] || 0, 1);
    elements.funnelChart.innerHTML = stages.map(([label, value]) => {
      const width = Math.max(22, (value / max) * 100);
      return `<div class="funnel-row"><span class="funnel-label">${escapeHtml(label)}</span><div class="funnel-track"><div class="funnel-shape" style="width:${width}%"></div></div><strong class="funnel-value">${formatadorNumero.format(value)}</strong></div>`;
    }).join("");
  }

  function renderLeadTime(filtered) {
    const configs = [
      ["RC → PC", "diasRcPc", "i-order"],
      ["PC → Remessa", "diasPcRemessa", "i-cart"],
      ["Remessa → Entrada", "desvioRemessaEntrada", "i-truck"],
      ["Entrada → SAP", "diasEntradaSap", "i-file"],
    ];
    const averages = configs.map(([, field]) => average(filtered.map((record) => record[field])));
    elements.leadTotal.textContent = `Total médio: ${averages.reduce((a, b) => a + b, 0).toFixed(1).replace(".", ",")} dias`;
    elements.leadTimeChart.innerHTML = configs.map(([label, field, icon], index) => {
      const values = filtered.map((record) => Number(record[field])).filter(Number.isFinite);
      const min = values.length ? Math.min(...values) : 0;
      const max = values.length ? Math.max(...values) : 0;
      const avg = averages[index];
      return `<div class="lead-stage"><b>${escapeHtml(label)}</b><div class="stage-icon"><svg><use href="#${icon}"></use></svg></div><strong>${avg.toFixed(1).replace(".", ",")}</strong><small>Mín: ${formatNumberCompact(min)} · Máx: ${formatNumberCompact(max)}</small></div>`;
    }).join("");
  }

  function formatNumberCompact(value) {
    const number = Number(value) || 0;
    return Number.isInteger(number) ? formatadorNumero.format(number) : number.toFixed(1).replace(".", ",");
  }

  function renderOtif(filtered) {
    const evaluable = filtered.filter((record) => parseDate(record.dataEntradaFisica) && parseDate(record.dataRemessaPrevista));
    const onTime = evaluable.filter((record) => parseDate(record.dataEntradaFisica) <= parseDate(record.dataRemessaPrevista)).length;
    const otif = evaluable.length ? onTime / evaluable.length * 100 : 0;
    const degree = Math.min(180, Math.max(0, otif * 1.8));
    elements.otifGauge.style.setProperty("--gauge-deg", `${degree}deg`);
    elements.otifValue.textContent = `${otif.toFixed(1).replace(".", ",")}%`;
    elements.otifDetail.textContent = evaluable.length ? `${onTime} de ${evaluable.length} entregas no prazo` : "Sem entregas avaliadas";
  }

  function renderGantt(orders) {
    const selected = [...orders]
      .filter((order) => order.rc || order.pc || order.remessa || order.entrada || order.sap)
      .sort((a, b) => (statusPrioridade.get(b.status) || 0) - (statusPrioridade.get(a.status) || 0) || b.delay - a.delay)
      .slice(0, 6);

    if (!selected.length) {
      elements.ganttChart.innerHTML = emptyState("i-timeline", "Não há datas suficientes para montar a timeline.");
      return;
    }

    const allDates = selected.flatMap((order) => [order.rc, order.pc, order.remessa, order.entrada, order.sap]).filter(Boolean);
    let minDate = new Date(Math.min(...allDates.map((date) => date.getTime())));
    let maxDate = new Date(Math.max(...allDates.map((date) => date.getTime())));
    if (minDate.getTime() === maxDate.getTime()) maxDate = new Date(maxDate.getTime() + 86400000);
    const range = Math.max(1, diffDays(maxDate, minDate));

    const axis = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(minDate.getTime() + range * index / 5 * 86400000);
      return `<span>${formatDateShort(date)}</span>`;
    }).join("");

    const segmentsFor = (order) => {
      const points = [
        [order.rc, order.pc || order.rc, "rc"],
        [order.pc, order.remessa || order.pc, "pc"],
        [order.remessa, order.entrada || order.remessa, "remessa"],
        [order.entrada, order.sap || order.entrada, "entrada"],
        [order.sap, order.sap ? new Date(order.sap.getTime() + 86400000) : null, "sap"],
      ];
      return points.filter(([start, end]) => start && end).map(([start, end, className]) => {
        const left = Math.max(0, Math.min(100, (diffDays(start, minDate) || 0) / range * 100));
        const width = Math.max(1, Math.min(100 - left, Math.max(1, (diffDays(end, start) || 1) / range * 100)));
        return `<span class="gantt-segment ${className}" style="left:${left}%;width:${width}%" title="${formatDate(start)} — ${formatDate(end)}"></span>`;
      }).join("");
    };

    elements.ganttChart.innerHTML = `
      <div class="gantt-header"><strong>Ordem</strong><div class="gantt-axis">${axis}</div></div>
      ${selected.map((order) => `<div class="gantt-row"><div class="gantt-order"><strong>${escapeHtml(order.order)}</strong><span>${escapeHtml(shortText(order.description, 34))}</span></div><div class="gantt-track">${segmentsFor(order)}</div></div>`).join("")}
      <div class="gantt-legend"><span style="--legend-color:#ff5a00">RC</span><span style="--legend-color:#ff9b59">PC</span><span style="--legend-color:#6c8fd7">Remessa</span><span style="--legend-color:#59b8ac">Entrada</span><span style="--legend-color:#72a832">SAP</span></div>
    `;
  }

  function renderHeatmap(filtered) {
    const buckets = [
      ["0", (d) => d === 0],
      ["1–5", (d) => d >= 1 && d <= 5],
      ["6–10", (d) => d >= 6 && d <= 10],
      ["11–20", (d) => d >= 11 && d <= 20],
      ["21–30", (d) => d >= 21 && d <= 30],
      ["31+", (d) => d >= 31],
    ];
    const groups = new Map();
    filtered.forEach((record) => {
      const name = supplierName(record);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(record);
    });
    const top = [...groups.entries()]
      .map(([name, items]) => ({ name, items, delayed: items.filter((item) => item.diasAtraso > 0).length }))
      .sort((a, b) => b.delayed - a.delayed || b.items.length - a.items.length)
      .slice(0, 6);

    if (!top.length) {
      elements.supplierHeatmap.innerHTML = emptyState("i-supplier", "Nenhum fornecedor no recorte.");
      return;
    }

    const counts = top.flatMap((group) => buckets.map(([, predicate]) => group.items.filter((item) => predicate(item.diasAtraso)).length));
    const max = Math.max(...counts, 1);
    const heatClass = (value) => value === 0 ? 0 : Math.min(5, Math.ceil(value / max * 5));
    elements.supplierHeatmap.innerHTML = `<div class="heatmap-grid"><div class="heatmap-cell heatmap-head">Fornecedor</div>${buckets.map(([label]) => `<div class="heatmap-cell heatmap-head">${label}</div>`).join("")}${top.map((group) => `<div class="heatmap-cell heatmap-name" title="${escapeHtml(group.name)}">${escapeHtml(shortText(group.name, 28))}</div>${buckets.map(([, predicate]) => { const value = group.items.filter((item) => predicate(item.diasAtraso)).length; return `<div class="heatmap-cell heat-${heatClass(value)}">${value}</div>`; }).join("")}`).join("")}</div>`;
  }

  function renderSupplierDelays(filtered) {
    const delayed = filtered.filter((record) => (
      !parseDate(record.dataEntradaFisica)
      && parseDate(record.dataRemessaPrevista)
      && record.diasAtraso > 0
    ));
    const groups = new Map();
    delayed.forEach((record) => {
      const supplier = supplierName(record);
      if (!groups.has(supplier)) groups.set(supplier, []);
      groups.get(supplier).push(record);
    });

    const ranking = [...groups.entries()]
      .map(([supplier, items]) => {
        const delays = items.map((item) => Number(item.diasAtraso) || 0);
        return {
          supplier,
          materials: items.length,
          orders: unique(items.map((item) => String(item.ordem || "").trim())).length,
          averageDelay: average(delays),
          maximumDelay: Math.max(...delays, 0),
          value: financialTotal(items),
        };
      })
      .sort((a, b) => (
        b.materials - a.materials
        || b.maximumDelay - a.maximumDelay
        || a.supplier.localeCompare(b.supplier, "pt-BR")
      ));

    elements.supplierDelaySummary.textContent = delayed.length
      ? `${formatadorNumero.format(ranking.length)} fornecedores · ${formatadorNumero.format(delayed.length)} materiais`
      : "Nenhum atraso no recorte";

    elements.supplierDelayTable.innerHTML = ranking.length
      ? ranking.map((item, index) => `<tr>
          <td><div class="supplier-delay-name"><span>${index + 1}</span><strong title="${escapeHtml(item.supplier)}">${escapeHtml(shortText(item.supplier, 55))}</strong></div></td>
          <td><strong class="delay-critical">${formatadorNumero.format(item.materials)}</strong></td>
          <td>${formatadorNumero.format(item.orders)}</td>
          <td>${item.averageDelay.toFixed(1).replace(".", ",")} dias</td>
          <td><strong class="delay-critical">${formatadorNumero.format(item.maximumDelay)} dias</strong></td>
          <td>${item.value ? formatadorMoedaDetalhe.format(item.value) : "—"}</td>
        </tr>`).join("")
      : `<tr><td colspan="6"><div class="history-empty"><svg><use href="#i-check"></use></svg><strong>Nenhum fornecedor com material atrasado.</strong><span>O recorte atual não possui remessas vencidas sem entrada física.</span></div></td></tr>`;
  }

  function renderInsights(filtered, orders) {
    const stageCounts = [
      ["RC → PC", orders.filter((order) => order.rc).length - orders.filter((order) => order.pc).length],
      ["PC → Remessa", orders.filter((order) => order.pc).length - orders.filter((order) => order.remessa).length],
      ["Remessa → Entrada", orders.filter((order) => order.remessa).length - orders.filter((order) => order.entrada).length],
      ["Entrada → SAP", orders.filter((order) => order.entrada).length - orders.filter((order) => order.sap).length],
    ].sort((a, b) => b[1] - a[1]);

    const worst = [...filtered].sort((a, b) => b.diasAtraso - a.diasAtraso)[0];
    const leadFields = [
      ["RC → PC", "diasRcPc"],
      ["PC → Remessa", "diasPcRemessa"],
      ["Remessa → Entrada", "desvioRemessaEntrada"],
      ["Entrada → SAP", "diasEntradaSap"],
    ].map(([label, field]) => [label, Math.max(0, ...filtered.map((record) => Number(record[field]) || 0))]).sort((a, b) => b[1] - a[1]);

    const supplierGroups = supplierStatistics(filtered);
    const topSupplier = supplierGroups[0];
    const delayedSupplier = [...supplierGroups].sort((a, b) => b.delayed - a.delayed)[0];
    const otifData = calculateOtif(filtered);

    const insights = [
      ["Maior gargalo", stageCounts[0]?.[0] || "—", `${Math.max(0, stageCounts[0]?.[1] || 0)} ordens`, "i-timeline"],
      ["Maior atraso", worst ? `Ordem ${worst.ordem}` : "—", worst ? `${worst.diasAtraso} dias` : "Sem atraso", "i-critical"],
      ["Maior lead time", leadFields[0]?.[1] ? `${formatNumberCompact(leadFields[0][1])} dias` : "—", leadFields[0]?.[0] || "Sem dados", "i-clock"],
      ["Maior volume", topSupplier?.name || "—", topSupplier ? `${topSupplier.items} itens` : "Sem fornecedor", "i-supplier"],
      ["Mais atrasos", delayedSupplier?.name || "—", delayedSupplier ? `${delayedSupplier.delayed} itens` : "Sem atraso", "i-truck"],
      ["Taxa de atendimento", `${otifData.percent.toFixed(1).replace(".", ",")}%`, `${otifData.onTime} de ${otifData.total} entregas`, "i-finance"],
    ];

    elements.insightGrid.innerHTML = insights.map(([label, value, detail, icon]) => `<div class="insight-item"><div class="insight-icon"><svg><use href="#${icon}"></use></svg></div><div class="insight-copy"><span>${escapeHtml(label)}</span><strong title="${escapeHtml(value)}">${escapeHtml(shortText(value, 25))}</strong><small>${escapeHtml(detail)}</small></div></div>`).join("");
  }

  function calculateOtif(list) {
    const evaluable = list.filter((record) => parseDate(record.dataEntradaFisica) && parseDate(record.dataRemessaPrevista));
    const onTime = evaluable.filter((record) => parseDate(record.dataEntradaFisica) <= parseDate(record.dataRemessaPrevista)).length;
    return { total: evaluable.length, onTime, percent: evaluable.length ? onTime / evaluable.length * 100 : 0 };
  }

  function supplierStatistics(list) {
    const groups = new Map();
    list.forEach((record) => {
      const name = supplierName(record);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(record);
    });
    return [...groups.entries()].map(([name, items]) => {
      const otif = calculateOtif(items);
      return {
        name,
        items: items.length,
        orders: unique(items.map((item) => item.ordem)).length,
        delayed: items.filter((item) => [STATUS.CRITICO, STATUS.VENCIDO].includes(item.status)).length,
        received: items.filter((item) => item.dataEntradaFisica).length,
        otif: otif.percent,
        value: financialTotal(items),
      };
    }).sort((a, b) => b.items - a.items);
  }

  function normalizeOrderQuery(value) {
    const digits = String(value || "").replace(/\D/g, "");
    return digits || String(value || "").trim();
  }

  function initializeOrderLookup() {
    const datalist = document.getElementById("orderLookupOptions");
    if (!datalist) return;
    const orders = unique(records.map((record) => String(record.ordem || "").trim()))
      .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }));
    datalist.innerHTML = orders.map((order) => `<option value="${escapeHtml(order)}"></option>`).join("");
  }

  function orderField(label, value, detail = "") {
    return `<div class="order-field"><span>${escapeHtml(label)}</span><strong title="${escapeHtml(value || "—")}">${escapeHtml(value || "—")}</strong>${detail ? `<small>${escapeHtml(detail)}</small>` : ""}</div>`;
  }

  function renderOrderLookup(value, options = {}) {
    const input = document.getElementById("orderLookupInput");
    const result = document.getElementById("orderLookupResult");
    const clearButton = document.getElementById("orderLookupClear");
    if (!input || !result || !clearButton) return;

    const query = normalizeOrderQuery(value ?? input.value);
    if (value !== undefined) input.value = query;
    clearButton.hidden = !query;

    if (!query) {
      result.innerHTML = `<div class="order-lookup-empty"><svg><use href="#i-order"></use></svg><div><strong>Consulte uma ordem</strong><span>Os dados completos serão exibidos neste espaço.</span></div></div>`;
      return;
    }

    const exactItems = records.filter((record) => String(record.ordem || "").trim() === query);

    if (!exactItems.length) {
      const matches = unique(records.map((record) => String(record.ordem || "").trim()))
        .filter((order) => order.includes(query))
        .sort((a, b) => a.localeCompare(b, "pt-BR", { numeric: true }))
        .slice(0, 10);

      result.innerHTML = matches.length
        ? `<div class="order-not-found"><strong>Nenhuma ordem exata encontrada.</strong><span>Selecione uma das ordens semelhantes:</span><div class="order-suggestions">${matches.map((order) => `<button type="button" data-order-suggestion="${escapeHtml(order)}">${escapeHtml(order)}</button>`).join("")}</div></div>`
        : `<div class="order-lookup-empty warning"><svg><use href="#i-alert"></use></svg><div><strong>Ordem não encontrada</strong><span>Confira o número digitado ou atualize a base do painel.</span></div></div>`;
      return;
    }

    const order = aggregateOrder(query, exactItems);
    const locations = unique(exactItems.map((item) => String(item.localInstalacao || "").trim()));
    const requisitions = unique(exactItems.map((item) => String(item.requisicao || "").trim()));
    const purchaseOrders = unique(exactItems.map((item) => String(item.pedido || "").trim()));
    const suppliers = unique(exactItems.map(supplierName));
    const invoices = unique(exactItems.map((item) => String(item.notaFiscal || "").trim()));
    const costCenters = unique(exactItems.map((item) => String(item.centroCusto || "").trim()));
    const received = exactItems.filter((item) => item.dataEntradaFisica).length;
    const pending = exactItems.length - received;

    result.innerHTML = `
      <div class="order-result-head">
        <div class="order-result-title">
          <span>Ordem consultada</span>
          <div><h3>${escapeHtml(query)}</h3>${statusPill(order.status)}</div>
          <p>${escapeHtml(order.description || "Sem descrição da ordem")}</p>
        </div>
        <div class="order-result-actions">
          <span>${formatadorNumero.format(exactItems.length)} ${exactItems.length === 1 ? "item" : "itens"}</span>
          <button class="button button-secondary" type="button" data-export-order="${escapeHtml(query)}"><svg><use href="#i-download"></use></svg>Exportar ordem</button>
        </div>
      </div>

      <div class="order-location-highlight">
        <svg><use href="#i-timeline"></use></svg>
        <div><span>Local de instalação</span><strong>${escapeHtml(locations.join(" • ") || "Não informado")}</strong></div>
      </div>

      <div class="order-summary-grid">
        ${orderField("Materiais", formatadorNumero.format(exactItems.length), `${received} recebidos · ${pending} pendentes`)}
        ${orderField("Valor mapeado", formatadorMoedaDetalhe.format(financialTotal(exactItems)), "Origem: aba BASE")}
        ${orderField("Requisição(ões)", requisitions.join(" • ") || "—", `${requisitions.length} identificada(s)`)}
        ${orderField("Pedido(s)", purchaseOrders.join(" • ") || "Sem pedido", `${purchaseOrders.length} identificado(s)`)}
        ${orderField("Fornecedor(es)", suppliers.join(" • ") || "—", `${suppliers.length} identificado(s)`)}
        ${orderField("Nota(s) fiscal(is)", invoices.join(" • ") || "Sem nota fiscal", `${invoices.length} identificada(s)`)}
        ${orderField("Centro(s) de custo", costCenters.join(" • ") || "—")}
        ${orderField("Pior atraso", order.delay ? `${order.delay} dias` : "Sem atraso", statusShort(order.status))}
      </div>

      <div class="order-date-flow">
        <div><span>Necessidade</span><strong>${formatDate(order.necessidade)}</strong></div>
        <div><span>Liberação RC</span><strong>${formatDate(order.rc)}</strong></div>
        <div><span>Criação PC</span><strong>${formatDate(order.pc)}</strong></div>
        <div><span>Remessa prevista</span><strong>${formatDate(order.remessa)}</strong></div>
        <div><span>Entrada física</span><strong>${formatDate(order.entrada)}</strong></div>
        <div><span>Lançamento SAP</span><strong>${formatDate(order.sap)}</strong></div>
      </div>

      <div class="order-items-title">
        <div><span class="eyebrow">Resultados da ordem</span><h3>Materiais e documentos</h3></div>
        <span>${formatadorNumero.format(exactItems.length)} registros encontrados</span>
      </div>

      <div class="table-scroll order-items-scroll">
        <table class="data-table order-detail-table">
          <thead><tr><th>Status</th><th>Material</th><th>Descrição</th><th>Local instalação</th><th>Requisição</th><th>Item RC</th><th>Pedido</th><th>Item pedido</th><th>Fornecedor</th><th>NF</th><th>Necessidade</th><th>Remessa</th><th>Entrada</th><th>Lançamento SAP</th><th>MIGO</th><th>MIRO</th><th>Ponto descarga</th><th>Valor</th></tr></thead>
          <tbody>${exactItems.map((record) => `<tr>
            <td>${statusPill(record.status)}</td>
            <td><strong>${escapeHtml(record.material || "—")}</strong></td>
            <td title="${escapeHtml(record.descricaoMaterial)}">${escapeHtml(shortText(record.descricaoMaterial, 44))}</td>
            <td>${escapeHtml(record.localInstalacao || "—")}</td>
            <td>${escapeHtml(record.requisicao || "—")}</td>
            <td>${escapeHtml(record.itemRequisicao || "—")}</td>
            <td>${escapeHtml(record.pedido || "—")}</td>
            <td>${escapeHtml(record.itemPedido || "—")}</td>
            <td title="${escapeHtml(supplierName(record))}">${escapeHtml(shortText(supplierName(record), 34))}</td>
            <td>${escapeHtml(record.notaFiscal || "—")}</td>
            <td>${formatDate(record.dataNecessidade)}</td>
            <td>${formatDate(record.dataRemessaPrevista)}</td>
            <td>${formatDate(record.dataEntradaFisica)}</td>
            <td>${formatDate(record.dataLancamentoSAP)}</td>
            <td>${escapeHtml(record.migo || "—")}</td>
            <td>${escapeHtml(record.miro || "—")}</td>
            <td>${escapeHtml(record.pontoDescarga || "—")}</td>
            <td>${record.valorMapeado ? formatadorMoedaDetalhe.format(record.valorMapeado) : "—"}</td>
          </tr>`).join("")}</tbody>
        </table>
      </div>`;

    if (options.scroll) {
      document.getElementById("orderLookupCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function renderDemandas() {
    const search = normalize(document.getElementById("demandSearch")?.value);
    const status = document.getElementById("demandStatusFilter")?.value || "todos";
    const supplier = document.getElementById("demandSupplierFilter")?.value || "todos";
    const filtered = records.filter((record) => {
      if (status !== "todos" && record.status !== status) return false;
      if (supplier !== "todos" && supplierName(record) !== supplier) return false;
      if (!search) return true;
      return normalize([
        record.ordem,
        record.material,
        record.descricaoMaterial,
        record.descricaoOrdem,
        record.requisicao,
        record.pedido,
        supplierName(record),
        record.notaFiscal,
      ].join(" ")).includes(search);
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.demandPageSize));
    state.demandPage = Math.min(state.demandPage, totalPages);
    const start = (state.demandPage - 1) * state.demandPageSize;
    const pageItems = filtered.slice(start, start + state.demandPageSize);
    const tbody = document.getElementById("demandTable");
    tbody.innerHTML = pageItems.length ? pageItems.map((record) => `<tr>
      <td>${statusPill(record.status)}</td>
      <td><button class="order-table-link" type="button" data-open-order="${escapeHtml(record.ordem)}">${escapeHtml(record.ordem)}</button></td>
      <td>${escapeHtml(record.material || "—")}</td>
      <td title="${escapeHtml(record.descricaoMaterial)}">${escapeHtml(shortText(record.descricaoMaterial, 42))}</td>
      <td title="${escapeHtml(supplierName(record))}">${escapeHtml(shortText(supplierName(record), 30))}</td>
      <td>${escapeHtml(record.pedido || "—")}</td>
      <td>${formatDate(record.dataNecessidade)}</td>
      <td>${formatDate(record.dataRemessaPrevista)}</td>
      <td><strong style="color:${record.diasAtraso > 0 ? "var(--danger)" : "var(--text-soft)"}">${record.diasAtraso || "—"}</strong></td>
      <td>${record.valorMapeado ? formatadorMoedaDetalhe.format(record.valorMapeado) : "—"}</td>
    </tr>`).join("") : `<tr><td colspan="10">Nenhum registro encontrado.</td></tr>`;

    document.getElementById("demandCount").textContent = `${formatadorNumero.format(filtered.length)} registros`;
    document.getElementById("pageIndicator").textContent = `${state.demandPage} / ${totalPages}`;
    document.getElementById("prevPage").disabled = state.demandPage <= 1;
    document.getElementById("nextPage").disabled = state.demandPage >= totalPages;
    return filtered;
  }

  function historyFilteredRecords() {
    const search = normalize(document.getElementById("historySearch")?.value);
    const month = document.getElementById("historyMonthFilter")?.value || "todos";
    const location = document.getElementById("historyLocationFilter")?.value || "todos";

    return completedHistory.filter((record) => {
      if (month !== "todos" && monthKey(record.dataEntradaFisica) !== month) return false;
      if (location !== "todos" && String(record.localInstalacao || "").trim() !== location) return false;
      if (!search) return true;

      return normalize([
        record.ordem,
        record.material,
        record.descricaoMaterial,
        record.descricaoOrdem,
        record.localInstalacao,
        record.requisicao,
        record.pedido,
        supplierName(record),
        record.notaFiscal,
        record.migo,
        record.miro,
        record.pontoDescarga,
      ].join(" ")).includes(search);
    });
  }

  function renderHistory() {
    const filtered = historyFilteredRecords();
    const currentMonth = monthKey(hoje);
    const uniqueOrders = unique(filtered.map((record) => String(record.ordem || "").trim()));
    const entriesThisMonth = filtered.filter(
      (record) => monthKey(record.dataEntradaFisica) === currentMonth
    ).length;
    const latestEntry = filtered
      .map((record) => record.dataEntradaFisica)
      .filter(Boolean)
      .sort()
      .reverse()[0];

    elements.historyKpis.innerHTML = summaryCards([
      ["Materiais na unidade", formatadorNumero.format(filtered.length), `${formatadorNumero.format(completedHistory.length)} no histórico completo`],
      ["Ordens com recebimento", formatadorNumero.format(uniqueOrders.length), "Ordens únicas no recorte atual"],
      ["Entradas neste mês", formatadorNumero.format(entriesThisMonth), monthLabel(currentMonth)],
      ["Valor recebido", formatadorMoeda.format(financialTotal(filtered)), latestEntry ? `Última entrada: ${formatDate(latestEntry)}` : "Sem entrada registrada"],
    ]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.historyPageSize));
    state.historyPage = Math.min(state.historyPage, totalPages);
    const start = (state.historyPage - 1) * state.historyPageSize;
    const pageItems = filtered.slice(start, start + state.historyPageSize);

    const tbody = document.getElementById("historyTable");
    tbody.innerHTML = pageItems.length
      ? pageItems.map((record) => `<tr>
          <td><span class="history-entry-date"><svg><use href="#i-check"></use></svg>${formatDate(record.dataEntradaFisica)}</span></td>
          <td><button class="history-order-link" type="button" data-history-order="${escapeHtml(record.ordem)}">${escapeHtml(record.ordem || "—")}</button></td>
          <td><strong>${escapeHtml(record.material || "—")}</strong></td>
          <td title="${escapeHtml(record.descricaoMaterial || "")}">${escapeHtml(shortText(record.descricaoMaterial, 42))}</td>
          <td title="${escapeHtml(record.localInstalacao || "")}">${escapeHtml(shortText(record.localInstalacao || "—", 34))}</td>
          <td>${escapeHtml(record.requisicao || "—")}</td>
          <td>${escapeHtml(record.pedido || "—")}</td>
          <td title="${escapeHtml(supplierName(record))}">${escapeHtml(shortText(supplierName(record), 30))}</td>
          <td>${escapeHtml(record.notaFiscal || "—")}</td>
          <td>${escapeHtml(record.migo || "—")}</td>
          <td>${formatDate(record.dataLancamentoSAP)}</td>
          <td>${record.valorMapeado ? formatadorMoedaDetalhe.format(record.valorMapeado) : "—"}</td>
        </tr>`).join("")
      : `<tr><td colspan="12"><div class="history-empty"><svg><use href="#i-check"></use></svg><strong>Nenhum material concluído encontrado.</strong><span>Ajuste os filtros ou atualize a base do painel.</span></div></td></tr>`;

    document.getElementById("historyCount").textContent =
      `${formatadorNumero.format(filtered.length)} materiais concluídos`;
    document.getElementById("historyPageIndicator").textContent =
      `${state.historyPage} / ${totalPages}`;
    document.getElementById("historyPrevPage").disabled = state.historyPage <= 1;
    document.getElementById("historyNextPage").disabled = state.historyPage >= totalPages;

    return filtered;
  }

  function provisioningFilteredRecords() {
    const search = normalize(document.getElementById("provisioningSearch")?.value);
    const status = document.getElementById("provisioningStatusFilter")?.value || "todos";
    return records.filter((record) => {
      const currentStatus = provisioningStatus(record);
      if (status !== "todos" && currentStatus !== status) return false;
      if (!search) return true;
      return normalize([
        record.ordem,
        record.material,
        record.descricaoMaterial,
        record.requisicao,
        record.responsavelAprovisionamento,
        record.localBag,
        record.observacaoAprovisionamento,
      ].join(" ")).includes(search);
    });
  }

  function provisioningInput(record, field, type = "text", extra = "") {
    const value = record[field] ?? "";
    if (!canEditProvisioning) return escapeHtml(value || "—");
    return `<input class="provisioning-input" data-provision-field="${field}" type="${type}" value="${escapeHtml(value)}" ${extra}>`;
  }

  function renderProvisioning() {
    const filtered = provisioningFilteredRecords();
    const allSeparated = records.filter((record) => provisioningStatus(record) === "Separado");
    const allPartial = records.filter((record) => provisioningStatus(record) === "Parcial");
    const allPending = records.filter((record) => provisioningStatus(record) === "Não separado");
    const separatedToday = records.filter((record) => (
      provisioningStatus(record) === "Separado"
      && parseDate(record.dataSeparacao)?.getTime() === hoje.getTime()
    )).length;
    const percent = records.length ? (allSeparated.length / records.length) * 100 : 0;

    elements.provisioningKpis.innerHTML = summaryCards([
      ["Materiais", formatadorNumero.format(records.length), "Total acompanhado"],
      ["Separados", formatadorNumero.format(allSeparated.length), `${percent.toFixed(1).replace(".", ",")}% concluído`],
      ["Parciais", formatadorNumero.format(allPartial.length), "Separação iniciada"],
      ["Não separados", formatadorNumero.format(allPending.length), "Aguardando separação"],
      ["Separados hoje", formatadorNumero.format(separatedToday), formatDate(hoje)],
    ]);

    const totalPages = Math.max(1, Math.ceil(filtered.length / state.provisioningPageSize));
    state.provisioningPage = Math.min(state.provisioningPage, totalPages);
    const start = (state.provisioningPage - 1) * state.provisioningPageSize;
    const pageItems = filtered.slice(start, start + state.provisioningPageSize);
    const tbody = document.getElementById("provisioningTable");
    tbody.innerHTML = pageItems.length ? pageItems.map((record) => {
      const currentStatus = provisioningStatus(record);
      const required = Number(record.qtdRequisitada) || 0;
      const unit = record.unidadeMedida || "";
      return `<tr data-provision-id="${record._id}">
        <td>${provisioningPill(currentStatus)}</td>
        <td><strong>${escapeHtml(record.ordem || "—")}</strong></td>
        <td>${escapeHtml(record.material || "—")}</td>
        <td title="${escapeHtml(record.descricaoMaterial || "")}">${escapeHtml(shortText(record.descricaoMaterial, 38))}</td>
        <td>${formatadorNumero.format(required)} ${escapeHtml(unit)}</td>
        <td>${provisioningInput(record, "qtdSeparada", "number", 'min="0" step="0.01"')}</td>
        <td>${provisioningInput(record, "dataSeparacao", "date")}</td>
        <td>${provisioningInput(record, "responsavelAprovisionamento")}</td>
        <td>${provisioningInput(record, "localBag")}</td>
        <td>${provisioningInput(record, "observacaoAprovisionamento")}</td>
        <td>${canEditProvisioning
          ? '<button class="button button-primary provisioning-save" type="button" data-save-provision>Salvar</button>'
          : '<span class="read-only-label">Consulta</span>'}</td>
      </tr>`;
    }).join("") : `<tr><td colspan="11">Nenhum material encontrado.</td></tr>`;

    document.getElementById("provisioningCount").textContent =
      `${formatadorNumero.format(filtered.length)} materiais`;
    document.getElementById("provisioningPageIndicator").textContent =
      `${state.provisioningPage} / ${totalPages}`;
    document.getElementById("provisioningPrevPage").disabled = state.provisioningPage <= 1;
    document.getElementById("provisioningNextPage").disabled = state.provisioningPage >= totalPages;
    document.getElementById("provisioningEditNotice").classList.toggle("read-only", !canEditProvisioning);
    document.getElementById("provisioningEditNotice").textContent = canEditProvisioning
      ? "Modo editável: altere a linha e clique em Salvar. As mudanças ficam armazenadas neste navegador."
      : "Modo de consulta. Para editar, abra administracao.html e importe a planilha atualizada.";
    elements.provisioningBadge.textContent = allPending.length > 999 ? "999+" : String(allPending.length);
    return filtered;
  }

  function renderTimeline() {
    const search = normalize(document.getElementById("timelineSearch")?.value);
    const orders = orderList(records)
      .filter((order) => !search || normalize(`${order.order} ${order.description}`).includes(search))
      .sort((a, b) => (statusPrioridade.get(b.status) || 0) - (statusPrioridade.get(a.status) || 0) || b.delay - a.delay)
      .slice(0, 40);

    const container = document.getElementById("timelineOrders");
    container.innerHTML = orders.length ? orders.map((order) => {
      const milestones = [
        ["Liberação RC", order.rc, "RC liberada"],
        ["Criação PC", order.pc, order.hasPedido ? "Pedido identificado" : "Aguardando pedido"],
        ["Remessa prevista", order.remessa, order.remessa ? `Previsão do fornecedor` : "Sem previsão"],
        ["Entrada física", order.entrada, order.entrada ? "Material recebido" : "Aguardando recebimento"],
        ["Lançamento SAP", order.sap, order.sap ? "Lançamento concluído" : "Aguardando lançamento"],
      ];
      return `<article class="timeline-order-card"><div class="timeline-order-head"><div><strong>Ordem ${escapeHtml(order.order)}</strong><span title="${escapeHtml(order.description)}">${escapeHtml(order.description || "Sem descrição")}</span></div>${statusPill(order.status)}</div><div class="order-timeline">${milestones.map(([label, date, detail]) => `<div class="order-milestone ${date ? "done" : "attention"}"><span>${escapeHtml(label)}</span><strong>${formatDate(date)}</strong><small>${escapeHtml(detail)}</small></div>`).join("")}</div></article>`;
    }).join("") : emptyState("i-timeline", "Nenhuma ordem localizada.");
  }

  function financeFilteredRecords() {
    if (state.financeMonth === "todos") return records;
    return records.filter(
      (record) => monthKey(record.dataNecessidade) === state.financeMonth
    );
  }

  function renderFinance() {
    const financialRecords = financeFilteredRecords();
    const selectedLabel = state.financeMonth === "todos"
      ? "Todos os meses"
      : monthLabel(state.financeMonth);

    const total = financialTotal(financialRecords);
    const committed = financialTotal(
      financialRecords.filter((record) => record.pedido)
    );
    const withoutOrder = financialTotal(
      financialRecords.filter((record) => !record.pedido)
    );
    const critical = financialTotal(
      financialRecords.filter(
        (record) => [STATUS.CRITICO, STATUS.VENCIDO].includes(record.status)
      )
    );

    document.getElementById("financeKpis").innerHTML = summaryCards([
      ["Valor mapeado", formatadorMoeda.format(total), "Pedido, item do pedido ou valor da RC"],
      ["Com pedido", formatadorMoeda.format(committed), percentualValor(committed, total)],
      ["Sem pedido", formatadorMoeda.format(withoutOrder), percentualValor(withoutOrder, total)],
      ["Exposição crítica", formatadorMoeda.format(critical), percentualValor(critical, total)],
    ]);

    elements.financeFilterSummary.textContent =
      `Automotiva • ${selectedLabel} • ${formatadorNumero.format(financialRecords.length)} materiais`;

    elements.monthlyFinanceTitle.textContent =
      state.financeMonth === "todos"
        ? "Projeção mensal"
        : `Projeção — ${selectedLabel}`;

    const months = new Map();
    financialRecords.forEach((record) => {
      const key = monthKey(record.dataNecessidade) || "Sem data";
      if (!months.has(key)) months.set(key, []);
      months.get(key).push(record);
    });

    const monthData = [...months.entries()]
      .map(([key, items]) => ({
        key,
        label: key === "Sem data"
          ? key
          : monthLabel(key).replace(" de ", "/"),
        value: financialTotal(items),
      }))
      .sort((a, b) => a.key.localeCompare(b.key))
      .slice(-10);

    renderVerticalBars(
      document.getElementById("monthlyFinance"),
      monthData
    );

    const orders = new Map();

    financialRecords.forEach((record) => {
      const orderNumber = record.ordem || "Sem ordem";

      if (!orders.has(orderNumber)) {
        orders.set(orderNumber, []);
      }

      orders.get(orderNumber).push(record);
    });

    const orderData = [...orders.entries()]
      .map(([orderNumber, items]) => {
        const description =
          items.find((item) => item.descricaoOrdem)?.descricaoOrdem ||
          items.find((item) => item.descricao)?.descricao ||
          "Sem descrição";

        const value = financialTotal(items);

        return {
          label: `${orderNumber} — ${description}`,
          value,
          display: formatadorMoeda.format(value),
        };
      })
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);

    renderBars(
      document.getElementById("orderCostRanking"),
      orderData
    );
  }

  function percentualValor(value, total) {
    return total ? `${(value / total * 100).toFixed(1).replace(".", ",")}% do valor mapeado` : "Sem valor mapeado";
  }

  function summaryCards(items) {
    return items.map(([label, value, detail]) => `<div class="summary-card"><span>${escapeHtml(label)}</span><strong title="${escapeHtml(value)}">${escapeHtml(shortText(value, 28))}</strong><small>${escapeHtml(detail)}</small></div>`).join("");
  }

  function renderBars(container, items) {
    const max = Math.max(...items.map((item) => item.value), 1);
    container.innerHTML = items.length ? items.map((item) => `<div class="bar-item"><span class="bar-label" title="${escapeHtml(item.label)}">${escapeHtml(shortText(item.label, 24))}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(1, item.value / max * 100)}%"></div></div><strong class="bar-value">${escapeHtml(item.display ?? formatNumberCompact(item.value))}</strong></div>`).join("") : emptyState("i-finance", "Sem dados para exibir.");
  }

  function renderVerticalBars(container, items) {
    const max = Math.max(...items.map((item) => item.value), 1);
    container.innerHTML = items.length ? items.map((item) => `<div class="vertical-bar-item"><span class="vertical-bar-value">${formatadorMoeda.format(item.value)}</span><div class="vertical-bar-track"><div class="vertical-bar-fill" style="height:${Math.max(1, item.value / max * 100)}%"></div></div><span class="vertical-bar-label">${escapeHtml(shortText(item.label, 16))}</span></div>`).join("") : emptyState("i-finance", "Não há valores mapeados.");
  }

  function emptyState(icon, message) {
    return `<div class="empty-state"><svg><use href="#${icon}"></use></svg><span>${escapeHtml(message)}</span></div>`;
  }

  function renderView(view) {
    if (view === "dashboard") renderDashboard();
    if (view === "demandas") renderDemandas();
    if (view === "historico") renderHistory();
    if (view === "aprovisionamento") renderProvisioning();
    if (view === "financeiro") renderFinance();
  }

  function switchView(view) {
    state.view = view;
    document.querySelectorAll(".view").forEach((section) => section.classList.toggle("active", section.id === `view-${view}`));
    document.querySelectorAll(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
    const titles = {
      dashboard: ["BPF CENTRAL", "Monitoramento de Demandas"],
      demandas: ["CONSULTAR DEMANDAS", "Base detalhada e filtros operacionais"],
      historico: ["HISTÓRICO CONCLUÍDOS", "Materiais disponíveis na unidade por data de entrada física"],
      aprovisionamento: ["APROVISIONAMENTO", "Materiais separados pelo time e localização física"],
      financeiro: ["FINANCEIRO", "Projeção e exposição de custos"],
      relatorios: ["RELATÓRIOS", "Exportações e resumo executivo"],
    };
    const [title, subtitle] = titles[view] || titles.dashboard;
    elements.pageTitle.textContent = title;
    elements.pageSubtitle.textContent = subtitle;
    document.body.classList.remove("mobile-sidebar-open");
    renderView(view);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function currentDemandResult() {
    return renderDemandas();
  }

  function csvValue(value) {
    const text = String(value ?? "").replace(/"/g, '""');
    return `"${text}"`;
  }

  function exportCsv(list, filename) {
    const headers = [
      ["Status", "status"],
      ["Ordem", "ordem"],
      ["Descrição da ordem", "descricaoOrdem"],
      ["Material", "material"],
      ["Descrição do material", "descricaoMaterial"],
      ["Local de instalação", "localInstalacao"],
      ["Requisição", "requisicao"],
      ["Item RC", "itemRequisicao"],
      ["Pedido", "pedido"],
      ["Item pedido", "itemPedido"],
      ["Nota fiscal", "notaFiscal"],
      ["Fornecedor", "fornecedorExport"],
      ["Data necessidade", "dataNecessidade"],
      ["Liberação RC", "dataLiberacaoRC"],
      ["Criação PC", "dataCriacaoPC"],
      ["Remessa prevista", "dataRemessaPrevista"],
      ["Entrada física", "dataEntradaFisica"],
      ["Lançamento SAP", "dataLancamentoSAP"],
      ["Documento MIGO", "migo"],
      ["Documento MIRO", "miro"],
      ["Ponto de descarga", "pontoDescarga"],
      ["Registrado no histórico", "registradoHistoricoEm"],
      ["Dias de atraso", "diasAtraso"],
      ["Valor mapeado", "valorMapeado"],
      ["Centro de custo", "centroCusto"],
      ["Qtd. requisitada", "qtdRequisitada"],
      ["UM", "unidadeMedida"],
      ["Qtd. separada", "qtdSeparada"],
      ["Status aprovisionamento", "statusAprovisionamentoExport"],
      ["Data da separação", "dataSeparacao"],
      ["Responsável aprovisionamento", "responsavelAprovisionamento"],
      ["Local/BAG", "localBag"],
      ["Observação aprovisionamento", "observacaoAprovisionamento"],
    ];
    const rows = list.map((record) => ({
      ...record,
      fornecedorExport: supplierName(record),
      statusAprovisionamentoExport: provisioningStatus(record),
    }));
    const csv = [
      headers.map(([label]) => csvValue(label)).join(";"),
      ...rows.map((record) => headers.map(([, key]) => csvValue(record[key])).join(";")),
    ].join("\r\n");
    const blob = new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
    showToast(`${formatadorNumero.format(list.length)} registros exportados.`);
  }

  function executiveSummary() {
    const orders = orderList(records);
    const receipts = receiptCounts(orders);
    const otif = calculateOtif(records);
    const totalValue = financialTotal(records);
    const receivedMaterials = records.filter(
      (record) => Boolean(parseDate(record.dataEntradaFisica))
    ).length;
    const delayedOrders = orders.filter(
      (order) => [STATUS.VENCIDO, STATUS.CRITICO].includes(order.status)
    ).length;
    const criticalOrders = orders.filter(
      (order) => order.status === STATUS.CRITICO
    ).length;

    return [
      "RESUMO EXECUTIVO — BPF CENTRAL",
      `Atualização: ${formatDateTime(dataset.meta?.geradoEm)}`,
      `Materiais: ${records.length}`,
      `Ordens únicas: ${orders.length}`,
      `Ordens com pedido: ${orders.filter((order) => order.hasPedido).length}`,
      `Ordens sem pedido: ${orders.filter((order) => !order.hasPedido).length}`,
      `Ordens com nota fiscal: ${orders.filter((order) => order.hasNF).length}`,
      `Materiais recebidos: ${receivedMaterials}`,
      `Ordens totalmente recebidas: ${receipts.full}`,
      `Ordens parcialmente recebidas: ${receipts.partial}`,
      `Ordens sem recebimento: ${receipts.none}`,
      `Ordens atrasadas: ${delayedOrders}`,
      `Ordens críticas: ${criticalOrders}`,
      `OTIF operacional: ${otif.percent.toFixed(1).replace(".", ",")}%`,
      `Valor mapeado: ${formatadorMoedaDetalhe.format(totalValue)}`,
    ].join("\\n");
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(showToast.timer);
    showToast.timer = window.setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function setupEvents() {
    document.querySelectorAll(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
    document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.go)));

    document.getElementById("sidebarToggle").addEventListener("click", () => document.body.classList.toggle("sidebar-collapsed"));
    document.getElementById("mobileMenu").addEventListener("click", () => document.body.classList.toggle("mobile-sidebar-open"));

    elements.monthFilter.addEventListener("change", (event) => { state.month = event.target.value; renderDashboard(); });
    elements.supplierFilter.addEventListener("change", (event) => { state.supplier = event.target.value; renderDashboard(); });
    elements.statusFilter.addEventListener("change", (event) => { state.status = event.target.value; renderDashboard(); });
    document.getElementById("clearFilters").addEventListener("click", () => {
      state.month = state.supplier = state.status = "todos";
      elements.monthFilter.value = elements.supplierFilter.value = elements.statusFilter.value = "todos";
      renderDashboard();
    });

    const demandInputs = ["demandSearch", "demandStatusFilter", "demandSupplierFilter"];
    demandInputs.forEach((id) => document.getElementById(id).addEventListener(id === "demandSearch" ? "input" : "change", () => { state.demandPage = 1; renderDemandas(); }));
    document.getElementById("prevPage").addEventListener("click", () => { state.demandPage = Math.max(1, state.demandPage - 1); renderDemandas(); });
    document.getElementById("nextPage").addEventListener("click", () => { state.demandPage += 1; renderDemandas(); });
    document.getElementById("demandExport").addEventListener("click", () => exportCsv(currentDemandResult(), "demandas_bpf_filtradas.csv"));

    const orderLookupForm = document.getElementById("orderLookupForm");
    const orderLookupInput = document.getElementById("orderLookupInput");
    const orderLookupResult = document.getElementById("orderLookupResult");

    orderLookupForm.addEventListener("submit", (event) => {
      event.preventDefault();
      renderOrderLookup(orderLookupInput.value, { scroll: true });
    });

    orderLookupInput.addEventListener("input", () => {
      const query = normalizeOrderQuery(orderLookupInput.value);
      if (!query) renderOrderLookup("");
    });

    document.getElementById("orderLookupClear").addEventListener("click", () => {
      orderLookupInput.value = "";
      renderOrderLookup("");
      orderLookupInput.focus();
    });

    orderLookupResult.addEventListener("click", (event) => {
      const suggestion = event.target.closest("[data-order-suggestion]");
      if (suggestion) renderOrderLookup(suggestion.dataset.orderSuggestion, { scroll: true });

      const exportButton = event.target.closest("[data-export-order]");
      if (exportButton) {
        const orderNumber = exportButton.dataset.exportOrder;
        exportCsv(records.filter((record) => String(record.ordem) === orderNumber), `ordem_${orderNumber}.csv`);
      }
    });

    document.getElementById("demandTable").addEventListener("click", (event) => {
      const button = event.target.closest("[data-open-order]");
      if (!button) return;
      renderOrderLookup(button.dataset.openOrder, { scroll: true });
    });

    const historyControls = [
      ["historySearch", "input"],
      ["historyMonthFilter", "change"],
      ["historyLocationFilter", "change"],
    ];
    historyControls.forEach(([id, eventName]) => {
      document.getElementById(id).addEventListener(eventName, () => {
        state.historyPage = 1;
        renderHistory();
      });
    });

    document.getElementById("historyClearFilters").addEventListener("click", () => {
      document.getElementById("historySearch").value = "";
      document.getElementById("historyMonthFilter").value = "todos";
      document.getElementById("historyLocationFilter").value = "todos";
      state.historyPage = 1;
      renderHistory();
    });

    document.getElementById("historyPrevPage").addEventListener("click", () => {
      state.historyPage = Math.max(1, state.historyPage - 1);
      renderHistory();
    });

    document.getElementById("historyNextPage").addEventListener("click", () => {
      state.historyPage += 1;
      renderHistory();
    });

    document.getElementById("historyExport").addEventListener("click", () => {
      exportCsv(historyFilteredRecords(), "historico_concluidos_bpf.csv");
    });

    document.getElementById("historyTable").addEventListener("click", (event) => {
      const button = event.target.closest("[data-history-order]");
      if (!button) return;
      switchView("demandas");
      renderOrderLookup(button.dataset.historyOrder, { scroll: true });
    });

    [["provisioningSearch", "input"], ["provisioningStatusFilter", "change"]]
      .forEach(([id, eventName]) => {
        document.getElementById(id).addEventListener(eventName, () => {
          state.provisioningPage = 1;
          renderProvisioning();
        });
      });

    document.getElementById("provisioningClearFilters").addEventListener("click", () => {
      document.getElementById("provisioningSearch").value = "";
      document.getElementById("provisioningStatusFilter").value = "todos";
      state.provisioningPage = 1;
      renderProvisioning();
    });
    document.getElementById("provisioningPrevPage").addEventListener("click", () => {
      state.provisioningPage = Math.max(1, state.provisioningPage - 1);
      renderProvisioning();
    });
    document.getElementById("provisioningNextPage").addEventListener("click", () => {
      state.provisioningPage += 1;
      renderProvisioning();
    });
    document.getElementById("provisioningExport").addEventListener("click", () => {
      exportCsv(provisioningFilteredRecords(), "aprovisionamento_bpf.csv");
    });
    document.getElementById("provisioningTable").addEventListener("click", (event) => {
      const saveButton = event.target.closest("[data-save-provision]");
      if (!saveButton || !canEditProvisioning) return;
      const row = saveButton.closest("[data-provision-id]");
      const record = records.find((item) => item._id === Number(row.dataset.provisionId));
      if (!record) return;
      row.querySelectorAll("[data-provision-field]").forEach((input) => {
        const field = input.dataset.provisionField;
        record[field] = field === "qtdSeparada"
          ? Math.max(0, Number(String(input.value).replace(",", ".")) || 0)
          : input.value.trim();
      });
      record.statusAprovisionamento = provisioningStatus(record);
      if (record.statusAprovisionamento === "Separado" && !record.dataSeparacao) {
        record.dataSeparacao = new Date().toISOString().slice(0, 10);
      }
      persistProvisioning();
      renderProvisioning();
      showToast(`Aprovisionamento do material ${record.material || ""} salvo.`);
    });

    elements.financeMonthFilter.addEventListener("change", (event) => {
      state.financeMonth = event.target.value;
      renderFinance();
    });

    document.getElementById("financeClearFilter").addEventListener("click", () => {
      state.financeMonth = "todos";
      elements.financeMonthFilter.value = "todos";
      renderFinance();
    });

    document.getElementById("exportButton").addEventListener("click", () => exportCsv(getFilteredRecords(), "demandas_bpf_painel.csv"));
    document.getElementById("reportFull").addEventListener("click", () => exportCsv(records, "demandas_bpf_completa.csv"));
    document.getElementById("reportCritical").addEventListener("click", () => exportCsv(records.filter((record) => [STATUS.CRITICO, STATUS.VENCIDO, STATUS.SEM_PREVISAO].includes(record.status)), "demandas_bpf_criticas.csv"));
    document.getElementById("reportHistory").addEventListener("click", () => exportCsv(completedHistory, "historico_concluidos_bpf.csv"));
    document.getElementById("reportSummary").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(executiveSummary());
        showToast("Resumo executivo copiado.");
      } catch {
        showToast("Não foi possível copiar automaticamente.");
      }
    });
    document.getElementById("reportPrint").addEventListener("click", () => window.print());

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        modal.hidden = true;
        document.body.classList.remove("mobile-sidebar-open");
      }
    });
  }

  function initialize() {
    elements.lastUpdate.textContent = formatDateTime(dataset.meta?.geradoEm);
    initializeFilters();
    initializeHistoryFilters();
    initializeOrderLookup();
    setupEvents();
    renderDashboard();
    elements.historyBadge.textContent = completedHistory.length > 999
      ? "999+"
      : String(completedHistory.length);
    renderProvisioning();
    if (!records.length) showToast("A base de dados está vazia. Execute atualizar_e_abrir.bat.");
  }

  initialize();
})();
