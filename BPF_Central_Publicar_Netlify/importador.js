(() => {
  "use strict";

  const STORAGE_KEY = "BPF_ADMIN_PREVIEW_V1";
  const IMPORT_DONE_KEY = "BPF_IMPORT_JUST_DONE";
  const publishedDataset = window.BPF_DATA || { meta: {}, registros: [], historicoConcluidos: [] };
  const params = new URLSearchParams(window.location.search);
  const mode = ["equipe", "admin"].includes(params.get("modo"))
    ? params.get("modo")
    : "equipe";

  function readPreview() {
    if (mode === "equipe") return null;
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      return parsed && Array.isArray(parsed.registros) ? parsed : null;
    } catch {
      return null;
    }
  }

  const previewDataset = readPreview();
  if (previewDataset) window.BPF_DATA = previewDataset;
  window.BPF_MODE = mode;

  const DEMAND_MAP = {
    "Ordem": "ordem",
    "Descrição breve da ordem": "descricaoOrdem",
    "Material": "material",
    "Descrição do material": "descricaoMaterial",
    "Requisição": "requisicao",
    "Local de instalação": "localInstalacao",
    "Data de envio da base": "dataEnvioBase",
    "Data da necessidade": "dataNecessidade",
    "Pedido": "pedido",
    "Nota fiscal": "notaFiscal",
    "Data de liberação da RC": "dataLiberacaoRC",
    "Data de criação do PC": "dataCriacaoPC",
    "Data de entrada física": "dataEntradaFisica",
    "Data de lançamento no SAP": "dataLancamentoSAP",
    "Data de remessa prevista": "dataRemessaPrevista",
    "Ponto de descarga": "pontoDescarga",
    "Documento material (MIGO)": "migo",
    "Documento material (MIRO)": "miro",
    "Dias RC → PC": "diasRcPc",
    "Dias PC → remessa": "diasPcRemessa",
    "Desvio remessa → entrada": "desvioRemessaEntrada",
    "Dias entrada → SAP": "diasEntradaSap",
    "Status FUP": "statusPlanilha",
    "Item da requisição": "itemRequisicao",
    "Item do pedido": "itemPedido",
    "Descrição do fornecedor": "fornecedor",
  };

  const DATE_HEADERS = new Set([
    "Data de envio da base",
    "Data da necessidade",
    "Data de liberação da RC",
    "Data de criação do PC",
    "Data de entrada física",
    "Data de lançamento no SAP",
    "Data de remessa prevista",
  ]);

  const NUMBER_FIELDS = new Set([
    "diasRcPc",
    "diasPcRemessa",
    "desvioRemessaEntrada",
    "diasEntradaSap",
  ]);

  function normalize(value) {
    return String(value ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function textClean(value) {
    if (value === null || value === undefined) return "";
    const text = String(value).trim();
    return /^\d+\.0$/.test(text) ? text.slice(0, -2) : text;
  }

  function numberValue(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    let text = String(value).trim().replace(/\s/g, "");
    if (!text) return null;
    if (text.includes(",") && text.includes(".")) {
      text = text.lastIndexOf(",") > text.lastIndexOf(".")
        ? text.replace(/\./g, "").replace(",", ".")
        : text.replace(/,/g, "");
    } else if (text.includes(",")) {
      text = text.replace(",", ".");
    }
    const parsed = Number(text);
    return Number.isFinite(parsed) ? parsed : null;
  }

  function isoDate(year, month, day) {
    if (![year, month, day].every(Number.isFinite)) return "";
    return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }

  function excelDate(value) {
    if (value === null || value === undefined || value === "") return "";
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
      return isoDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
    }

    if (typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 100000) {
      const parsed = window.XLSX?.SSF?.parse_date_code(value);
      return parsed ? isoDate(parsed.y, parsed.m, parsed.d) : "";
    }

    const text = String(value).trim();
    const br = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (br) return isoDate(Number(br[3]), Number(br[2]), Number(br[1]));

    const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

    const serial = numberValue(text);
    if (serial !== null && serial >= 1 && serial <= 100000) {
      const parsed = window.XLSX?.SSF?.parse_date_code(serial);
      return parsed ? isoDate(parsed.y, parsed.m, parsed.d) : "";
    }
    return text;
  }

  function nowWithOffset() {
    const now = new Date();
    const offset = -now.getTimezoneOffset();
    const sign = offset >= 0 ? "+" : "-";
    const abs = Math.abs(offset);
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 19);
    return `${local}${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
  }

  function rowAccessor(row) {
    const map = new Map(Object.entries(row).map(([key, value]) => [normalize(key), value]));
    return (header) => map.get(normalize(header));
  }

  function worksheetRows(workbook, requestedName) {
    const actualName = workbook.SheetNames.find(
      (name) => normalize(name) === normalize(requestedName)
    );
    if (!actualName) {
      throw new Error(`A aba "${requestedName}" não foi encontrada. Abas disponíveis: ${workbook.SheetNames.join(", ")}.`);
    }
    const rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[actualName], {
      raw: true,
      defval: "",
      blankrows: false,
    });
    return { actualName, rows };
  }

  function worksheetRowsOptional(workbook, requestedName) {
    const actualName = workbook.SheetNames.find(
      (name) => normalize(name) === normalize(requestedName)
    );
    if (!actualName) return { actualName: "", rows: [] };
    const rows = window.XLSX.utils.sheet_to_json(workbook.Sheets[actualName], {
      raw: true,
      defval: "",
      blankrows: false,
    });
    return { actualName, rows };
  }

  function validateHeaders(rows, sheetName, required) {
    if (!rows.length) throw new Error(`A aba "${sheetName}" está vazia.`);
    const available = new Set(Object.keys(rows[0]).map(normalize));
    const missing = required.filter((header) => !available.has(normalize(header)));
    if (missing.length) {
      throw new Error(`A aba "${sheetName}" não possui as colunas obrigatórias: ${missing.join(", ")}.`);
    }
  }

  function mapKey(...parts) {
    return parts.map((part) => textClean(part).toUpperCase()).join("\u001f");
  }

  function provisioningStatus(required, separated) {
    const requiredQty = numberValue(required) || 0;
    const separatedQty = numberValue(separated) || 0;
    if (separatedQty <= 0) return "Não separado";
    if (requiredQty > 0 && separatedQty < requiredQty) return "Parcial";
    return "Separado";
  }

  function buildProvisioningIndex(rows) {
    const index = new Map();
    rows.forEach((row) => {
      const get = rowAccessor(row);
      const key = mapKey(get("Ordem"), get("Material"), get("Requisição"));
      if (key === "\u001f\u001f") return;
      const requiredQty = numberValue(get("Qtd.requisitada"));
      const separatedQty = numberValue(get("Qtd. separada"));
      index.set(key, {
        qtdRequisitada: requiredQty,
        unidadeMedida: textClean(get("UM")),
        qtdSeparada: separatedQty || 0,
        statusAprovisionamento: provisioningStatus(requiredQty, separatedQty),
        dataSeparacao: excelDate(get("Data da separação")),
        responsavelAprovisionamento: textClean(get("Responsável")),
        localBag: textClean(get("Local/BAG")),
        observacaoAprovisionamento: textClean(get("Observação")),
      });
    });
    return index;
  }

  function buildBaseIndexes(baseRows) {
    const byOrder = new Map();
    const byRequest = new Map();
    const entryByOrder = new Map();
    const entryByRequest = new Map();
    const entryByWorkOrder = new Map();

    function selectBest(index, key, row) {
      const current = index.get(key);
      const currentTotal = current ? numberValue(rowAccessor(current)("Tot.Item.Pedido")) || 0 : -Infinity;
      const candidateTotal = numberValue(rowAccessor(row)("Tot.Item.Pedido")) || 0;
      if (!current || candidateTotal > currentTotal) index.set(key, row);
    }

    function selectLatest(index, key, value) {
      const date = excelDate(value);
      if (!date) return;
      const current = index.get(key) || "";
      if (!current || date > current) index.set(key, date);
    }

    baseRows.forEach((row) => {
      const get = rowAccessor(row);
      const material = textClean(get("Material"));
      const order = textClean(get("Pedido"));
      const request = textClean(get("Requis."));
      const workOrder = textClean(get("Nr.Ordem"));
      const entryDate = get("Data Entrada Física");

      if (order && material) {
        const key = mapKey(order, material);
        selectBest(byOrder, key, row);
        selectLatest(entryByOrder, key, entryDate);
      }
      if (request && material) {
        const key = mapKey(request, material);
        selectBest(byRequest, key, row);
        selectLatest(entryByRequest, key, entryDate);
      }
      if (workOrder && material) {
        selectLatest(entryByWorkOrder, mapKey(workOrder, material), entryDate);
      }
    });

    return {
      byOrder,
      byRequest,
      entryByOrder,
      entryByRequest,
      entryByWorkOrder,
    };
  }

  function financeValue(get, header) {
    return Math.round((numberValue(get(header)) || 0) * 100) / 100;
  }

  function convertDemand(row, indexes) {
    const get = rowAccessor(row);
    const record = {};

    Object.entries(DEMAND_MAP).forEach(([header, field]) => {
      const value = get(header);
      if (DATE_HEADERS.has(header)) record[field] = excelDate(value);
      else if (NUMBER_FIELDS.has(field)) record[field] = numberValue(value);
      else record[field] = textClean(value);
    });

    const material = textClean(get("Material"));
    const order = textClean(get("Pedido"));
    const request = textClean(get("Requisição"));
    const workOrder = textClean(get("Ordem"));

    let base = order ? indexes.byOrder.get(mapKey(order, material)) : null;
    if (!base && request) base = indexes.byRequest.get(mapKey(request, material));
    const baseGet = rowAccessor(base || {});

    let entryDate = order ? indexes.entryByOrder.get(mapKey(order, material)) || "" : "";
    if (!entryDate && request) entryDate = indexes.entryByRequest.get(mapKey(request, material)) || "";
    if (!entryDate && workOrder) entryDate = indexes.entryByWorkOrder.get(mapKey(workOrder, material)) || "";

    const demandEntryDate = textClean(record.dataEntradaFisica);
    if (entryDate) {
      record.dataEntradaFisica = entryDate;
      record.origemDataEntradaFisica = "BASE - Data Entrada Física SAP";
    } else if (demandEntryDate) {
      record.origemDataEntradaFisica = "DEMANDA - valor calculado";
    } else {
      record.dataEntradaFisica = "";
      record.origemDataEntradaFisica = "";
    }

    const demandSupplier = textClean(record.fornecedor);
    if (!demandSupplier || normalize(demandSupplier) === "nao encontrado") {
      record.fornecedor = textClean(baseGet("Descrição"));
    }

    record.valorItemPedido = financeValue(baseGet, "V. Item Ped");
    record.valorTotalPedido = financeValue(baseGet, "Tot.Item.Pedido");
    record.valorRC = financeValue(baseGet, "Valor RC");
    record.moeda = textClean(baseGet("Moeda do item")) || "BRL";
    record.centroCusto = textClean(baseGet("Centro cst"));
    record.itemRequisicaoBase = textClean(baseGet("Item"));
    return record;
  }

  function sha1(text) {
    const bytes = new TextEncoder().encode(text);
    const bitLength = bytes.length * 8;
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
    const buffer = new Uint8Array(paddedLength);
    buffer.set(bytes);
    buffer[bytes.length] = 0x80;
    const view = new DataView(buffer.buffer);
    view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000), false);
    view.setUint32(paddedLength - 4, bitLength >>> 0, false);

    let h0 = 0x67452301;
    let h1 = 0xefcdab89;
    let h2 = 0x98badcfe;
    let h3 = 0x10325476;
    let h4 = 0xc3d2e1f0;
    const words = new Uint32Array(80);
    const rotate = (value, bits) => (value << bits) | (value >>> (32 - bits));

    for (let offset = 0; offset < paddedLength; offset += 64) {
      for (let i = 0; i < 16; i += 1) words[i] = view.getUint32(offset + i * 4, false);
      for (let i = 16; i < 80; i += 1) {
        words[i] = rotate(words[i - 3] ^ words[i - 8] ^ words[i - 14] ^ words[i - 16], 1) >>> 0;
      }

      let a = h0;
      let b = h1;
      let c = h2;
      let d = h3;
      let e = h4;

      for (let i = 0; i < 80; i += 1) {
        let f;
        let k;
        if (i < 20) {
          f = (b & c) | (~b & d);
          k = 0x5a827999;
        } else if (i < 40) {
          f = b ^ c ^ d;
          k = 0x6ed9eba1;
        } else if (i < 60) {
          f = (b & c) | (b & d) | (c & d);
          k = 0x8f1bbcdc;
        } else {
          f = b ^ c ^ d;
          k = 0xca62c1d6;
        }
        const temp = (rotate(a, 5) + f + e + k + words[i]) >>> 0;
        e = d;
        d = c;
        c = rotate(b, 30) >>> 0;
        b = a;
        a = temp;
      }

      h0 = (h0 + a) >>> 0;
      h1 = (h1 + b) >>> 0;
      h2 = (h2 + c) >>> 0;
      h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0;
    }

    return [h0, h1, h2, h3, h4]
      .map((value) => value.toString(16).padStart(8, "0"))
      .join("");
  }

  function historyKey(record) {
    const parts = [
      textClean(record.ordem),
      textClean(record.material),
      textClean(record.requisicao),
      textClean(record.itemRequisicao) || textClean(record.itemRequisicaoBase),
      textClean(record.pedido),
      textClean(record.itemPedido),
      textClean(record.localInstalacao),
      textClean(record.descricaoMaterial),
    ];
    return sha1(parts.join("|").toUpperCase());
  }

  function hasValue(value) {
    return value !== null && value !== undefined && value !== "";
  }

  function updateHistory(records, generatedAt) {
    const previous = Array.isArray(publishedDataset.historicoConcluidos)
      ? publishedDataset.historicoConcluidos
      : [];
    const byKey = new Map();

    previous.forEach((item) => {
      if (!item || typeof item !== "object") return;
      const key = textClean(item.chaveHistorico) || historyKey(item);
      byKey.set(key, { ...item, chaveHistorico: key });
    });

    records.filter((record) => textClean(record.dataEntradaFisica)).forEach((record) => {
      const key = historyKey(record);
      const previousItem = byKey.get(key);
      const consolidated = { ...(previousItem || {}) };
      Object.entries(record).forEach(([field, value]) => {
        if (hasValue(value) || !(field in consolidated)) consolidated[field] = value;
      });
      consolidated.chaveHistorico = key;
      consolidated.registradoHistoricoEm = textClean(previousItem?.registradoHistoricoEm) || generatedAt;
      consolidated.ultimaAtualizacaoHistorico = generatedAt;
      consolidated.origemHistorico = "Data de entrada física";
      byKey.set(key, consolidated);
    });

    return [...byKey.values()].sort((a, b) => {
      return String(b.dataEntradaFisica || "").localeCompare(String(a.dataEntradaFisica || ""))
        || String(b.ordem || "").localeCompare(String(a.ordem || ""), "pt-BR", { numeric: true })
        || String(b.material || "").localeCompare(String(a.material || ""), "pt-BR", { numeric: true });
    });
  }

  function buildPayload(fileName, demandRows, baseRows, provisioningRows = []) {
    const indexes = buildBaseIndexes(baseRows);
    const provisioning = buildProvisioningIndex(provisioningRows);
    const records = demandRows
      .map((row) => convertDemand(row, indexes))
      .map((record) => {
        const key = mapKey(record.ordem, record.material, record.requisicao);
        const item = provisioning.get(key) || {};
        const requiredQty = item.qtdRequisitada ?? numberValue(record.qtdRequisitada) ?? 0;
        const separatedQty = item.qtdSeparada ?? 0;
        return {
          ...record,
          qtdRequisitada: requiredQty,
          unidadeMedida: item.unidadeMedida || record.unidadeMedida || "",
          qtdSeparada: separatedQty,
          statusAprovisionamento: provisioningStatus(requiredQty, separatedQty),
          dataSeparacao: item.dataSeparacao || "",
          responsavelAprovisionamento: item.responsavelAprovisionamento || "",
          localBag: item.localBag || "",
          observacaoAprovisionamento: item.observacaoAprovisionamento || "",
        };
      })
      .filter((record) => record.ordem);
    const generatedAt = nowWithOffset();
    const completedHistory = updateHistory(records, generatedAt);
    const orders = new Set(records.map((record) => record.ordem).filter(Boolean));
    const historyOrders = new Set(completedHistory.map((record) => record.ordem).filter(Boolean));
    const receivedFromBase = records.filter(
      (record) => record.dataEntradaFisica
        && record.origemDataEntradaFisica === "BASE - Data Entrada Física SAP"
    ).length;
    const receivedFromDemand = records.filter(
      (record) => record.dataEntradaFisica
        && record.origemDataEntradaFisica === "DEMANDA - valor calculado"
    ).length;
    const received = receivedFromBase + receivedFromDemand;
    const provisioned = records.filter((record) => record.statusAprovisionamento === "Separado").length;
    const partial = records.filter((record) => record.statusAprovisionamento === "Parcial").length;
    const notProvisioned = records.length - provisioned - partial;

    return {
      meta: {
        fonte: fileName,
        geradoEm: generatedAt,
        totalLinhas: records.length,
        totalOrdens: orders.size,
        abasLidas: provisioningRows.length
          ? ["DEMANDA", "BASE", "APROVISIONAMENTO"]
          : ["DEMANDA", "BASE"],
        origemGeracao: "Importação no navegador",
        recebimento: {
          campoPrincipal: "BASE - Data Entrada Física",
          materiaisRecebidos: received,
          recebidosDiretoBaseSAP: receivedFromBase,
          recebidosSomenteDemanda: receivedFromDemand,
          materiaisNaoRecebidos: records.length - received,
        },
        historicoConcluidos: {
          arquivo: "historico incorporado ao dados.js",
          totalMateriais: completedHistory.length,
          totalOrdens: historyOrders.size,
          regra: "Data de entrada física preenchida",
        },
        aprovisionamento: {
          totalMateriais: records.length,
          separados: provisioned,
          parciais: partial,
          naoSeparados: notProvisioned,
          regra: "Quantidade separada comparada à quantidade requisitada",
        },
      },
      registros: records,
      historicoConcluidos: completedHistory,
    };
  }

  function downloadFile(content, fileName, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadDataset(dataset = window.BPF_DATA) {
    const content = `window.BPF_DATA = ${JSON.stringify(dataset)};\n`;
    downloadFile(content, "dados.js", "text/javascript;charset=utf-8");
  }

  function setModal({ title, message, details = "", error = false }) {
    const modal = document.getElementById("importModal");
    if (!modal) return;
    document.getElementById("importModalTitle").textContent = title;
    document.getElementById("importModalMessage").textContent = message;
    const detailElement = document.getElementById("importModalDetails");
    detailElement.innerHTML = details;
    modal.classList.toggle("modal-error", error);
    modal.hidden = false;
  }

  function summaryDetails(dataset) {
    const meta = dataset.meta || {};
    const receipt = meta.recebimento || {};
    return [
      ["Arquivo", meta.fonte || "—"],
      ["Materiais", meta.totalLinhas ?? 0],
      ["Ordens", meta.totalOrdens ?? 0],
      ["Recebidos", receipt.materiaisRecebidos ?? 0],
      ["Pendentes", receipt.materiaisNaoRecebidos ?? 0],
      ["Histórico", meta.historicoConcluidos?.totalMateriais ?? 0],
      ["Separados", meta.aprovisionamento?.separados ?? 0],
    ].map(([label, value]) => (
      `<div class="import-stat"><span>${label}</span><strong>${String(value).replace(/[<>&"]/g, "")}</strong></div>`
    )).join("");
  }

  function setImportButtonBusy(button, busy) {
    button.disabled = busy;
    button.setAttribute("aria-busy", String(busy));
    button.innerHTML = busy
      ? `<svg><use href="#i-refresh"></use></svg><span>Lendo Excel...</span>`
      : `<svg><use href="#i-file"></use></svg><span>${previewDataset ? "Trocar Excel" : "Importar Excel"}</span>`;
  }

  async function importWorkbook(file, button) {
    if (!window.XLSX) {
      setModal({
        title: "Leitor de Excel indisponível",
        message: "O arquivo vendor/xlsx.full.min.js não foi carregado. Verifique se todos os arquivos do projeto foram publicados.",
        error: true,
      });
      return;
    }

    setImportButtonBusy(button, true);
    try {
      const buffer = await file.arrayBuffer();
      const workbook = window.XLSX.read(buffer, { type: "array", cellDates: true });
      const demand = worksheetRows(workbook, "DEMANDA");
      const base = worksheetRows(workbook, "BASE");
      const provisioning = worksheetRowsOptional(workbook, "APROVISIONAMENTO");
      validateHeaders(demand.rows, demand.actualName, ["Ordem", "Material"]);
      validateHeaders(base.rows, base.actualName, ["Material"]);

      const payload = buildPayload(file.name, demand.rows, base.rows, provisioning.rows);
      if (!payload.registros.length) {
        throw new Error("Nenhuma demanda com número de ordem foi encontrada.");
      }

      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      sessionStorage.setItem(IMPORT_DONE_KEY, "1");
      const url = new URL(window.location.href);
      url.searchParams.set("modo", "admin");
      url.searchParams.set("_importado", Date.now().toString());
      window.location.replace(url.toString());
    } catch (error) {
      setModal({
        title: "Não foi possível importar o Excel",
        message: error instanceof Error ? error.message : String(error),
        error: true,
      });
      setImportButtonBusy(button, false);
    }
  }

  function configureMode() {
    document.body.dataset.mode = mode;
    const importButton = document.getElementById("importButton");
    const fileInput = document.getElementById("excelFileInput");
    const current = window.BPF_DATA || publishedDataset;

    if (mode === "equipe") {
      importButton.hidden = true;
      return;
    }

    importButton.hidden = false;
    importButton.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", () => {
      const [file] = fileInput.files || [];
      if (file) importWorkbook(file, importButton);
      fileInput.value = "";
    });

    document.getElementById("discardImportButton").addEventListener("click", () => {
      localStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(IMPORT_DONE_KEY);
      const url = new URL(window.location.href);
      url.searchParams.delete("_importado");
      window.location.replace(url.toString());
    });

    if (sessionStorage.getItem(IMPORT_DONE_KEY) === "1" && previewDataset) {
      sessionStorage.removeItem(IMPORT_DONE_KEY);
      setModal({
        title: "Excel importado com sucesso",
        message: "O painel já está usando a nova base neste navegador.",
        details: summaryDetails(current),
      });
    }
  }

  function setupModal() {
    const modal = document.getElementById("importModal");
    if (!modal) return;
    document.getElementById("closeImportModal").addEventListener("click", () => { modal.hidden = true; });
    document.getElementById("closeImportModalButton").addEventListener("click", () => { modal.hidden = true; });
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.hidden = true;
    });
  }

  window.BPF_IMPORTER = {
    mode,
    publishedDataset,
    previewDataset,
    downloadDataset,
    buildPayloadForValidation: buildPayload,
  };

  document.addEventListener("DOMContentLoaded", () => {
    setupModal();
    configureMode();
  });
})();
