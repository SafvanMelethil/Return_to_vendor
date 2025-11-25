
let suppliers = [];
let materials = [];
let lines = [];
let logoDataUrl = null;

// ---------- Helpers ----------

function parseScannedCode(raw) {
  if (!raw) return "";
  let code = String(raw).trim();

  // GS1: look for 01 + 14 digits (GTIN)
  const gs1Match = code.match(/01(\d{14})/);
  if (gs1Match) {
    let gtin = gs1Match[1]; // e.g., 06285128019224
    // We'll use BOTH 14-digit and 13-digit (without leading zero) as candidates later
    return gtin;
  }

  if (code.length > 14) {
    const seqMatch = code.match(/(\d{13,14})/);
    if (seqMatch) {
      return seqMatch[1];
    }
  }

  return code;
}

function normalizeSupplierCode(str) {
  return (str || "").toString().trim().replace(/[.\s]/g, "");
}

function formatDateDisplay(iso) {
  if (!iso) return "";
  const parts = String(iso).split("-");
  if (parts.length !== 3) return iso;
  const [y, m, d] = parts;
  return `${d}-${m}-${y}`;
}

async function loadLogo() {
  try {
    const res = await fetch("logo.jpg");
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.readAsDataURL(blob);
    });
  } catch (e) {
    console.error("Error loading logo:", e);
    return null;
  }
}

async function loadData() {
  const [supRes, matRes] = await Promise.all([
    fetch("suppliers.json"),
    fetch("materials.json")
  ]);
  suppliers = await supRes.json();
  materials = await matRes.json();

  const supplierSelect = document.getElementById("supplierSelect");
  supplierSelect.innerHTML = '<option value="">-- Select Supplier --</option>';
  suppliers.forEach((s) => {
    const opt = document.createElement("option");
    opt.value = s.supplierCode;
    opt.textContent = s.supplierName;
    supplierSelect.appendChild(opt);
  });
}

// ---------- UI Setup ----------

function setupEvents() {
  const supplierSelect = document.getElementById("supplierSelect");
  const supplierCodeInput = document.getElementById("supplierCode");
  const materialCodeInput = document.getElementById("materialCode");
  const descriptionInput = document.getElementById("description");
  const materialSearchInput = document.getElementById("materialSearch");
  const materialSuggestions = document.getElementById("materialSuggestions");
  const addLineBtn = document.getElementById("addLineBtn");
  const generatePdfBtn = document.getElementById("generatePdfBtn");
  const clearFormBtn = document.getElementById("clearFormBtn");

  // Date as DD-MM-YYYY
  const currentDateInput = document.getElementById("currentDate");
  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, "0");
  const d = String(today.getDate()).padStart(2, "0");
  currentDateInput.value = `${d}-${m}-${y}`;

  // Supplier sync both ways
  supplierSelect.addEventListener("change", () => {
    const code = supplierSelect.value;
    supplierCodeInput.value = code || "";
  });

  function syncSupplierFromCode() {
    const raw = supplierCodeInput.value;
    const norm = normalizeSupplierCode(raw);
    if (!norm) {
      supplierSelect.value = "";
      return;
    }
    const found = suppliers.find(
      (s) => normalizeSupplierCode(s.supplierCode) === norm
    );
    if (found) {
      supplierSelect.value = found.supplierCode;
      supplierCodeInput.value = found.supplierCode;
    } else {
      supplierSelect.value = "";
    }
  }

  supplierCodeInput.addEventListener("change", syncSupplierFromCode);
  supplierCodeInput.addEventListener("blur", syncSupplierFromCode);
  supplierCodeInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      syncSupplierFromCode();
    }
  });

  // Description search
  materialSearchInput.addEventListener("input", () => {
    const query = materialSearchInput.value.trim().toLowerCase();
    materialSuggestions.innerHTML = "";
    if (!query || !materials || !materials.length) return;
    const matches = materials
      .filter((m) => (m.description || "").toLowerCase().includes(query))
      .slice(0, 25);
    matches.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.description;
      materialSuggestions.appendChild(opt);
    });
  });

  materialSearchInput.addEventListener("change", () => {
    const selected = materialSearchInput.value.trim().toLowerCase();
    if (!selected) return;
    const match = materials.find(
      (m) => (m.description || "").toLowerCase() === selected
    );
    if (!match) return;

    const codeToUse =
      (match.barcode && String(match.barcode).trim()) ||
      (match.materialCode && String(match.materialCode).trim());

    if (codeToUse) {
      materialCodeInput.value = codeToUse;
    }
    descriptionInput.value = match.description || "";
  });

  // Material lookup via code / barcode / QR
  function lookupMaterial() {
    const raw = materialCodeInput.value.trim();
    if (!raw) {
      descriptionInput.value = "";
      return;
    }

    const firstPart = raw.split(" ")[0];
    const parsed = parseScannedCode(raw);

    const candidatesSet = new Set();
    const addCandidate = (val) => {
      if (!val) return;
      const s = String(val).trim();
      if (s) candidatesSet.add(s);
    };

    addCandidate(raw);
    addCandidate(firstPart);
    addCandidate(parsed);

    // If parsed is 14 digits from GS1, also try 13-digit without leading zero
    if (parsed && /^\d{14}$/.test(parsed)) {
      addCandidate(parsed);
      if (parsed.startsWith("0")) {
        addCandidate(parsed.slice(1));
      }
    }
    if (parsed && /^\d{13}$/.test(parsed)) {
      addCandidate(parsed);
      addCandidate("0" + parsed);
    }

    const candidates = Array.from(candidatesSet);

    const mat = materials.find((m) => {
      const code1 = (m.materialCode || "").toString().trim();
      const code2 = (m.barcode || "").toString().trim();
      return candidates.includes(code1) || candidates.includes(code2);
    });

    if (mat) {
      descriptionInput.value = mat.description;
      const displayCode =
        (mat.barcode && String(mat.barcode).trim()) ||
        (mat.materialCode && String(mat.materialCode).trim()) ||
        parsed ||
        firstPart;
      materialCodeInput.value = displayCode;
    } else {
      descriptionInput.value = "NOT FOUND";
    }
  }

  materialCodeInput.addEventListener("change", lookupMaterial);
  materialCodeInput.addEventListener("blur", lookupMaterial);
  materialCodeInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      lookupMaterial();
    }
  });

  // Add line
  addLineBtn.addEventListener("click", () => {
    const materialRaw = materialCodeInput.value.trim();
    const cleanedCode = materialRaw || "";
    const description = descriptionInput.value.trim();
    const expiryDate = document.getElementById("expiryDate").value;
    const batch = document.getElementById("batch").value.trim();
    const qtyVal = document.getElementById("qty").value;
    const priceVal = document.getElementById("price").value;
    const reason = document.getElementById("reason").value.trim();

    if (!cleanedCode || !description || description === "NOT FOUND") {
      alert("Please select/scan a valid material so that description is found.");
      return;
    }
    if (!qtyVal || Number(qtyVal) <= 0) {
      alert("Please enter a valid quantity.");
      return;
    }
    if (!priceVal || Number(priceVal) < 0) {
      alert("Please enter price per piece.");
      return;
    }

    const qty = Number(qtyVal);
    const price = Number(priceVal);
    const amount = qty * price;

    lines.push({
      materialCode: cleanedCode,
      description,
      expiryDate,
      batch,
      qty,
      amount,
      reason
    });

    renderLines();
    clearLineInputs();
  });

  generatePdfBtn.addEventListener("click", generatePdf);
  clearFormBtn.addEventListener("click", clearForm);
}

function renderLines() {
  const tbody = document.querySelector("#linesTable tbody");
  tbody.innerHTML = "";
  let total = 0;

  lines.forEach((line, index) => {
    total += line.amount;
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>${index + 1}</td>
      <td>${line.materialCode}</td>
      <td>${line.description}</td>
      <td>${formatDateDisplay(line.expiryDate) || ""}</td>
      <td>${line.batch || ""}</td>
      <td>${line.qty}</td>
      <td>${line.amount.toFixed(2)}</td>
      <td>${line.reason || ""}</td>
      <td><button class="btn danger" data-index="${index}">X</button></td>
    `;
    tbody.appendChild(tr);
  });

  document.getElementById("totalAmount").textContent = total.toFixed(2);

  tbody.querySelectorAll("button.btn.danger").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const idx = Number(e.target.getAttribute("data-index"));
      lines.splice(idx, 1);
      renderLines();
    });
  });
}

function clearLineInputs() {
  document.getElementById("materialCode").value = "";
  document.getElementById("materialSearch").value = "";
  document.getElementById("description").value = "";
  document.getElementById("expiryDate").value = "";
  document.getElementById("batch").value = "";
  document.getElementById("qty").value = 1;
  document.getElementById("price").value = "";
  document.getElementById("reason").value = "";
}

function clearForm() {
  document.getElementById("supplierSelect").value = "";
  document.getElementById("supplierCode").value = "";
  document.getElementById("invoiceNumber").value = "";
  lines = [];
  renderLines();
  clearLineInputs();
  document.getElementById("receiverName").value = "";
  document.getElementById("receiverSignature").value = "";
}

// ---------- PDF Generation ----------

function generatePdf() {
  if (lines.length === 0) {
    alert("Please add at least one line before generating PDF.");
    return;
  }

  const supplierSelect = document.getElementById("supplierSelect");
  const supplierName = supplierSelect.options[supplierSelect.selectedIndex]?.text || "";
  const supplierCode = document.getElementById("supplierCode").value.trim();
  const invoiceNumber = document.getElementById("invoiceNumber").value.trim();
  const currentDateDisplay = document.getElementById("currentDate").value;
  const receiverName = document.getElementById("receiverName").value.trim();
  const receiverSignature = document.getElementById("receiverSignature").value.trim();

  if (!supplierName) {
    alert("Please select supplier name from dropdown.");
    return;
  }
  if (!supplierCode) {
    alert("Please enter supplier code.");
    return;
  }
  if (!invoiceNumber) {
    alert("Please enter invoice number.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Logo
  if (logoDataUrl) {
    try {
      const imgWidth = 35;
      const imgX = (pageWidth - imgWidth) / 2;
      doc.addImage(logoDataUrl, "JPEG", imgX, 6, imgWidth, 18);
    } catch (e) {
      console.error("Error adding logo:", e);
    }
  }

  // Title
  doc.setFontSize(18);
  doc.setFont(undefined, "bold");
  doc.text("RETURN TO VENDOR", pageWidth / 2, 30, { align: "center" });

  doc.setFontSize(11);
  doc.setFont(undefined, "normal");

  // Vendor info box
  const boxX = 20;
  const boxY = 36;
  const boxW = pageWidth - 40;
  const boxH = 22;

  doc.setLineWidth(0.4);
  doc.roundedRect(boxX, boxY, boxW, boxH, 2, 2);

  const rightX = boxX + boxW - 60;
  doc.text(`Supplier: ${supplierName}`, boxX + 4, boxY + 8);
  doc.text(`Supplier Code: ${supplierCode}`, boxX + 4, boxY + 15);
  doc.text(`Date: ${currentDateDisplay}`, rightX, boxY + 8);
  doc.text(`Invoice No: ${invoiceNumber}`, rightX, boxY + 15);

  // Table body
  const tableBody = lines.map((line, index) => [
    index + 1,
    line.description,
    formatDateDisplay(line.expiryDate) || "",
    line.batch || "",
    line.qty,
    line.amount.toFixed(2),
    line.reason || ""
  ]);

  doc.autoTable({
    startY: boxY + boxH + 6,
    head: [["S.No", "Description", "Expiry Date", "Batch", "QTY", "Total Amount", "Reason"]],
    body: tableBody,
    theme: "grid",
    styles: {
      fontSize: 9,
      lineColor: [0, 0, 0],
      lineWidth: 0.3,
      valign: "middle"
    },
    headStyles: {
      fillColor: [37, 99, 235],
      textColor: 255,
      halign: "center",
      fontStyle: "bold"
    },
    margin: { left: boxX, right: 20 },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 80 },
      2: { cellWidth: 30 },
      3: { cellWidth: 30 },
      4: { cellWidth: 15, halign: "center" },
      5: { cellWidth: 30, halign: "right" },
      6: { cellWidth: 35 }
    }
  });

  let finalY = doc.lastAutoTable.finalY || (boxY + boxH + 10);

  // Receiver box
  const boxX2 = boxX;
  const boxW2 = boxW;
  const boxY2 = finalY + 12;
  const boxH2 = 28;

  doc.setLineWidth(0.4);
  doc.roundedRect(boxX2, boxY2, boxW2, boxH2, 2, 2);

  doc.setFontSize(11);
  doc.text("Receiver Name & Signature", boxX2 + boxW2 / 2, boxY2 + 7, {
    align: "center"
  });

  doc.setFontSize(10);
  doc.text("Receiver Name:", boxX2 + 4, boxY2 + 15);
  doc.text(receiverName || "", boxX2 + 40, boxY2 + 15);
  doc.text("Signature:", boxX2 + 4, boxY2 + 23);
  doc.text(receiverSignature || "", boxX2 + 40, boxY2 + 23);

  const safeSupplierCode = supplierCode.replace(/\s+/g, "");
  const fileName = `RTV_${safeSupplierCode || "NA"}_${invoiceNumber}.pdf`;
  doc.save(fileName);
}

window.addEventListener("DOMContentLoaded", async () => {
  logoDataUrl = await loadLogo();
  await loadData();
  setupEvents();
});
