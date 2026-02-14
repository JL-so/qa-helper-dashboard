/* ==========================================================
   QA Helper Dashboard — script.js
   No frameworks. DOM + events + validation + localStorage.
   Modules:
     1) Bug report generator (validation + structured output + copy)
     2) Test case checklist (CRUD + done + localStorage)
     3) Severity/Priority helper (impact+frequency => recommendation)
     4) Metrics (pass rate + defect breakdown)
     5) Notes manager (CRUD + search + localStorage)
   ========================================================== */

(() => {
  "use strict";

  /* ------------------------------
     Storage keys + state
  ------------------------------ */
  const LS = {
    checklist: "qa_helper_checklist_v1",
    notes: "qa_helper_notes_v1",
    bugDrafts: "qa_helper_bug_drafts_v1",
  };

  const state = {
    checklist: loadJson(LS.checklist, []),
    notes: loadJson(LS.notes, []),
    bugDrafts: loadJson(LS.bugDrafts, []),
  };

  /* ------------------------------
     DOM helpers
  ------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function uid(prefix = "id") {
    return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now()}`;
  }

  function escapeHtml(str = "") {
    return str
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function nowLabel() {
    return new Date().toLocaleString();
  }

  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(toast._t);
    toast._t = setTimeout(() => (t.style.display = "none"), 1800);
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return structuredClone(fallback);
      return JSON.parse(raw);
    } catch {
      return structuredClone(fallback);
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function clampInt(n, min = 0) {
    const x = Number.isFinite(+n) ? Math.trunc(+n) : 0;
    return Math.max(min, x);
  }

  function pct(part, total) {
    if (!total || total <= 0) return 0;
    return (part / total) * 100;
  }

  function formatPct(x) {
    if (!Number.isFinite(x)) return "—";
    return `${x.toFixed(2)}%`;
  }

  function getGlobalQuery() {
    return ($("#globalSearch")?.value || "").trim().toLowerCase();
  }

  /* ------------------------------
     Navigation / routing
  ------------------------------ */
  const nav = $("#nav");
  nav?.addEventListener("click", (e) => {
    const btn = e.target.closest(".nav__item");
    if (!btn) return;
    setRoute(btn.dataset.route);
  });

  function setRoute(route) {
    $$(".nav__item").forEach((b) => b.classList.toggle("is-active", b.dataset.route === route));
    $$(".page").forEach((p) => p.classList.toggle("is-active", p.dataset.page === route));
    $("#main")?.focus({ preventScroll: true });

    // rerender content that depends on filtering/search
    renderChecklist();
    renderNotes();
    renderBugDrafts();
  }

  /* ------------------------------
     Global search + import/export
  ------------------------------ */
  $("#globalSearch")?.addEventListener("input", () => {
    renderChecklist();
    renderNotes();
  });

  $("#exportBtn")?.addEventListener("click", () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      checklist: state.checklist,
      notes: state.notes,
      bugDrafts: state.bugDrafts,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "qa-helper-dashboard-data.json";
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Экспортировано в JSON");
  });

  $("#importFile")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);

      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.checklist)) state.checklist = parsed.checklist;
        if (Array.isArray(parsed.notes)) state.notes = parsed.notes;
        if (Array.isArray(parsed.bugDrafts)) state.bugDrafts = parsed.bugDrafts;

        saveJson(LS.checklist, state.checklist);
        saveJson(LS.notes, state.notes);
        saveJson(LS.bugDrafts, state.bugDrafts);

        renderAll();
        toast("Импорт выполнен");
      } else {
        toast("Некорректный JSON");
      }
    } catch {
      toast("Ошибка импорта JSON");
    } finally {
      e.target.value = "";
    }
  });

  /* ------------------------------
     Form validation helpers
  ------------------------------ */
  function clearFormErrors(form) {
    $$(".field", form).forEach((f) => f.classList.remove("is-invalid"));
    $$("[data-error-for]", form).forEach((el) => (el.textContent = ""));
  }

  function setFieldError(form, fieldId, msg) {
    const field = form.querySelector(`#${CSS.escape(fieldId)}`)?.closest(".field");
    const err = form.querySelector(`[data-error-for="${CSS.escape(fieldId)}"]`);
    if (field) field.classList.add("is-invalid");
    if (err) err.textContent = msg;
  }

  function validateRequiredText(form, id, { min = 1, label = "Поле" } = {}) {
    const el = form.querySelector(`#${CSS.escape(id)}`);
    const v = (el?.value || "").trim();
    if (!v) {
      setFieldError(form, id, `${label}: обязательное поле`);
      return false;
    }
    if (v.length < min) {
      setFieldError(form, id, `${label}: минимум ${min} символов`);
      return false;
    }
    return true;
  }

  function validateRequiredSelect(form, id, { label = "Поле" } = {}) {
    const el = form.querySelector(`#${CSS.escape(id)}`);
    const v = (el?.value || "").trim();
    if (!v) {
      setFieldError(form, id, `${label}: выбери значение`);
      return false;
    }
    return true;
  }

  /* ==========================================================
     MODULE 1: Bug Report Generator
  ========================================================== */
  const bugForm = $("#bugForm");
  const bugOutput = $("#bugOutput");
  const bugOutputEmpty = $("#bugOutputEmpty");
  const copyBugBtn = $("#copyBugBtn");
  const downloadBugBtn = $("#downloadBugBtn");

  function makeBugText(data) {
    const attachments = data.attachments
      ? data.attachments
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const lines = [
      `SUMMARY: ${data.summary}`,
      ``,
      `PROJECT: ${data.project}`,
      `ENVIRONMENT: ${data.env}`,
      `SEVERITY: ${data.severity}`,
      `PRIORITY: ${data.priority}`,
      ``,
      `STEPS TO REPRODUCE:`,
      normalizeSteps(data.steps),
      ``,
      `ACTUAL RESULT:`,
      data.actual,
      ``,
      `EXPECTED RESULT:`,
      data.expected,
      ``,
    ];

    if (attachments.length) {
      lines.push(`ATTACHMENTS:`);
      attachments.forEach((a, i) => lines.push(`- ${a}`));
      lines.push(``);
    }

    lines.push(`CREATED: ${nowLabel()}`);

    return lines.join("\n");
  }

  function normalizeSteps(steps) {
    // If user didn't use numbering, we keep as-is but trim.
    const s = steps.trim();
    // Try to ensure it looks like numbered list:
    const hasNumbering = /^\s*\d+\)\s+/m.test(s) || /^\s*\d+\.\s+/m.test(s);
    if (hasNumbering) return s;
    // Split by lines and auto-number:
    const rows = s.split("\n").map((x) => x.trim()).filter(Boolean);
    if (!rows.length) return s;
    return rows.map((x, i) => `${i + 1}) ${x}`).join("\n");
  }

  function setBugOutput(text) {
    bugOutput.textContent = text;
    const has = !!text.trim();
    bugOutputEmpty.style.display = has ? "none" : "grid";
    copyBugBtn.disabled = !has;
    downloadBugBtn.disabled = !has;
  }

  bugForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    clearFormErrors(bugForm);

    const ok =
      validateRequiredText(bugForm, "bugProject", { min: 2, label: "Проект" }) &
      validateRequiredText(bugForm, "bugEnv", { min: 3, label: "Окружение" }) &
      validateRequiredText(bugForm, "bugSummary", { min: 5, label: "Заголовок" }) &
      validateRequiredSelect(bugForm, "bugSeverity", { label: "Severity" }) &
      validateRequiredSelect(bugForm, "bugPriority", { label: "Priority" }) &
      validateRequiredText(bugForm, "bugSteps", { min: 10, label: "Steps" }) &
      validateRequiredText(bugForm, "bugActual", { min: 3, label: "Actual result" }) &
      validateRequiredText(bugForm, "bugExpected", { min: 3, label: "Expected result" });

    if (!ok) {
      toast("Проверь обязательные поля");
      return;
    }

    const data = {
      project: $("#bugProject").value.trim(),
      env: $("#bugEnv").value.trim(),
      summary: $("#bugSummary").value.trim(),
      severity: $("#bugSeverity").value,
      priority: $("#bugPriority").value,
      steps: $("#bugSteps").value,
      actual: $("#bugActual").value.trim(),
      expected: $("#bugExpected").value.trim(),
      attachments: ($("#bugAttachments").value || "").trim(),
    };

    const text = makeBugText(data);
    setBugOutput(text);
    toast("Баг-репорт сформирован");
  });

  $("#resetBugBtn")?.addEventListener("click", () => {
    bugForm.reset();
    clearFormErrors(bugForm);
    setBugOutput("");
    toast("Форма очищена");
  });

  copyBugBtn?.addEventListener("click", async () => {
    const text = bugOutput.textContent || "";
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      toast("Скопировано");
    } catch {
      // fallback
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      toast("Скопировано");
    }
  });

  downloadBugBtn?.addEventListener("click", () => {
    const text = bugOutput.textContent || "";
    if (!text.trim()) return;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `bug-report_${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Скачано .txt");
  });

  $("#saveBugDraftBtn")?.addEventListener("click", () => {
    // Save either generated output or raw form snapshot
    const output = (bugOutput.textContent || "").trim();

    const snapshot = {
      id: uid("bd"),
      createdAt: new Date().toISOString(),
      project: ($("#bugProject").value || "").trim(),
      summary: ($("#bugSummary").value || "").trim(),
      severity: $("#bugSeverity")?.value || "",
      priority: $("#bugPriority")?.value || "",
      output,
      form: {
        env: ($("#bugEnv").value || "").trim(),
        steps: ($("#bugSteps").value || "").trim(),
        actual: ($("#bugActual").value || "").trim(),
        expected: ($("#bugExpected").value || "").trim(),
        attachments: ($("#bugAttachments").value || "").trim(),
      },
    };

    // basic validation to avoid storing empty draft
    if (!snapshot.project && !snapshot.summary && !snapshot.output) {
      toast("Нечего сохранять");
      return;
    }

    state.bugDrafts.unshift(snapshot);
    saveJson(LS.bugDrafts, state.bugDrafts);
    renderBugDrafts();
    refreshStats();
    toast("Черновик сохранён");
  });

  $("#clearBugDraftsBtn")?.addEventListener("click", () => {
    if (!confirm("Очистить все черновики багов?")) return;
    state.bugDrafts = [];
    saveJson(LS.bugDrafts, state.bugDrafts);
    renderBugDrafts();
    refreshStats();
    toast("Черновики очищены");
  });

  function renderBugDrafts() {
    const root = $("#bugDraftsList");
    if (!root) return;

    const q = getGlobalQuery();
    const items = state.bugDrafts.filter((d) => {
      if (!q) return true;
      const hay = `${d.project} ${d.summary} ${d.severity} ${d.priority} ${d.output}`.toLowerCase();
      return hay.includes(q);
    });

    root.innerHTML = "";
    if (!items.length) {
      root.innerHTML = `<div class="muted">Черновиков пока нет.</div>`;
      return;
    }

    for (const d of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `
        <div class="item__top">
          <div>
            <div class="item__title">${escapeHtml(d.summary || "(без заголовка)")}</div>
            <div class="item__meta">${escapeHtml(d.project || "—")} • ${new Date(d.createdAt).toLocaleString()}</div>
          </div>
          <div class="badge">${escapeHtml(d.severity || "—")} • ${escapeHtml(d.priority || "—")}</div>
        </div>

        <div class="item__actions">
          <button class="iconBtn" data-act="load" data-id="${d.id}">Загрузить в форму</button>
          <button class="iconBtn" data-act="copy" data-id="${d.id}">Копировать текст</button>
          <button class="iconBtn iconBtn--danger" data-act="del" data-id="${d.id}">Удалить</button>
        </div>
      `;

      el.addEventListener("click", async (ev) => {
        const btn = ev.target.closest("button[data-act]");
        if (!btn) return;
        const id = btn.dataset.id;
        const act = btn.dataset.act;
        const draft = state.bugDrafts.find((x) => x.id === id);
        if (!draft) return;

        if (act === "del") {
          state.bugDrafts = state.bugDrafts.filter((x) => x.id !== id);
          saveJson(LS.bugDrafts, state.bugDrafts);
          renderBugDrafts();
          refreshStats();
          toast("Удалено");
        }

        if (act === "copy") {
          const text = (draft.output || "").trim();
          if (!text) return toast("В черновике нет сгенерированного текста");
          try {
            await navigator.clipboard.writeText(text);
            toast("Скопировано");
          } catch {
            toast("Не удалось скопировать");
          }
        }

        if (act === "load") {
          // Load into form (and output if exists)
          $("#bugProject").value = draft.project || "";
          $("#bugEnv").value = draft.form?.env || "";
          $("#bugSummary").value = draft.summary || "";
          $("#bugSeverity").value = draft.severity || "";
          $("#bugPriority").value = draft.priority || "";
          $("#bugSteps").value = draft.form?.steps || "";
          $("#bugActual").value = draft.form?.actual || "";
          $("#bugExpected").value = draft.form?.expected || "";
          $("#bugAttachments").value = draft.form?.attachments || "";
          clearFormErrors(bugForm);

          setBugOutput(draft.output || "");
          toast("Загружено в форму");
        }
      });

      root.appendChild(el);
    }
  }

  /* ==========================================================
     MODULE 2: Test Case Checklist (CRUD + done + localStorage)
  ========================================================== */
  const checklistForm = $("#checklistForm");
  const checklistList = $("#checklistList");
  const tcFilter = $("#tcFilter");

  checklistForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    clearFormErrors(checklistForm);

    const ok = validateRequiredText(checklistForm, "tcText", { min: 3, label: "Название тест-кейса" });
    if (!ok) {
      toast("Заполни название тест-кейса");
      return;
    }

    const item = {
      id: uid("tc"),
      text: $("#tcText").value.trim(),
      project: ($("#tcProject").value || "").trim(),
      type: $("#tcType").value,
      priority: $("#tcPriority").value,
      module: ($("#tcModule").value || "").trim(),
      done: false,
      createdAt: new Date().toISOString(),
    };

    state.checklist.unshift(item);
    saveJson(LS.checklist, state.checklist);

    checklistForm.reset();
    renderChecklist();
    refreshStats();
    toast("Добавлено");
  });

  $("#clearChecklistBtn")?.addEventListener("click", () => {
    if (!confirm("Очистить весь чек-лист?")) return;
    state.checklist = [];
    saveJson(LS.checklist, state.checklist);
    renderChecklist();
    refreshStats();
    toast("Чек-лист очищен");
  });

  tcFilter?.addEventListener("change", renderChecklist);

  function renderChecklist() {
    if (!checklistList) return;

    const q = getGlobalQuery();
    const f = tcFilter?.value || "all";

    const items = state.checklist.filter((x) => {
      if (f === "open" && x.done) return false;
      if (f === "done" && !x.done) return false;

      if (!q) return true;
      const hay = `${x.text} ${x.project} ${x.type} ${x.priority} ${x.module}`.toLowerCase();
      return hay.includes(q);
    });

    checklistList.innerHTML = "";

    if (!items.length) {
      checklistList.innerHTML = `<div class="muted">Пока пусто. Добавь пункт слева.</div>`;
      updateChecklistProgress();
      return;
    }

    for (const x of items) {
      const el = document.createElement("div");
      el.className = `item checkRow ${x.done ? "is-done" : ""}`;
      el.innerHTML = `
        <div class="checkRow__box">
          <input type="checkbox" ${x.done ? "checked" : ""} aria-label="Отметить выполненным">
        </div>
        <div class="checkRow__content">
          <div class="checkRow__title">${escapeHtml(x.text)}</div>
          <div class="item__meta">
            ${escapeHtml(x.project || "—")} • ${escapeHtml(x.module || "—")} •
            <span class="badge">${escapeHtml(x.type)}</span>
            <span class="badge">${escapeHtml(x.priority)}</span>
          </div>
          <div class="item__actions">
            <button class="iconBtn iconBtn--danger" data-act="del">Удалить</button>
          </div>
        </div>
      `;

      const checkbox = $("input[type='checkbox']", el);
      checkbox.addEventListener("change", () => {
        const item = state.checklist.find((i) => i.id === x.id);
        if (!item) return;
        item.done = checkbox.checked;
        saveJson(LS.checklist, state.checklist);
        renderChecklist();
        refreshStats();
      });

      $(".iconBtn[data-act='del']", el).addEventListener("click", () => {
        state.checklist = state.checklist.filter((i) => i.id !== x.id);
        saveJson(LS.checklist, state.checklist);
        renderChecklist();
        refreshStats();
        toast("Удалено");
      });

      checklistList.appendChild(el);
    }

    updateChecklistProgress();
  }

  function updateChecklistProgress() {
    const bar = $("#tcProgressBar");
    const text = $("#tcProgressText");
    if (!bar || !text) return;

    const total = state.checklist.length;
    const done = state.checklist.filter((x) => x.done).length;

    const p = total ? Math.round((done / total) * 100) : 0;
    bar.style.width = `${p}%`;
    text.textContent = `${p}% выполнено • ${done}/${total}`;
  }

  /* ==========================================================
     MODULE 3: Severity & Priority helper
  ========================================================== */
  const sevForm = $("#sevForm");

  sevForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    clearFormErrors(sevForm);

    const ok =
      validateRequiredSelect(sevForm, "impact", { label: "Impact" }) &
      validateRequiredSelect(sevForm, "frequency", { label: "Frequency" });

    if (!ok) {
      toast("Выбери Impact и Frequency");
      return;
    }

    const impact = $("#impact").value;
    const frequency = $("#frequency").value;
    const scope = $("#scope").value;

    const rec = recommendSeverityPriority({ impact, frequency, scope });

    $("#sevOut").textContent = rec.severity;
    $("#prioOut").textContent = rec.priority;

    $("#sevExplanation").innerHTML = `
      <b>Почему так:</b> ${escapeHtml(rec.reason)}
      <br><br>
      <span class="muted">Подсказка:</span> Severity — про <b>влияние</b> на продукт, Priority — про <b>срочность исправления</b>.
    `;

    $("#sevTemplate").textContent =
      `Impact: ${impactLabel(impact)}\n` +
      `Frequency: ${frequencyLabel(frequency)}\n` +
      `Scope: ${scopeLabel(scope)}\n` +
      `Suggested: Severity ${rec.severity} / Priority ${rec.priority}`;

    toast("Рекомендация готова");
  });

  $("#sevResetBtn")?.addEventListener("click", () => {
    sevForm.reset();
    clearFormErrors(sevForm);
    $("#sevOut").textContent = "—";
    $("#prioOut").textContent = "—";
    $("#sevExplanation").innerHTML = `Выбери <b>Impact</b> и <b>Frequency</b>, затем нажми <b>Рассчитать</b>.`;
    $("#sevTemplate").textContent = `Impact: —\nFrequency: —\nSuggested: Severity — / Priority —`;
    toast("Сброшено");
  });

  $("#copySevTemplateBtn")?.addEventListener("click", async () => {
    const t = $("#sevTemplate")?.textContent || "";
    if (!t.trim()) return;
    try {
      await navigator.clipboard.writeText(t);
      toast("Скопировано");
    } catch {
      toast("Не удалось скопировать");
    }
  });

  function impactLabel(v) {
    return (
      {
        blocker: "Blocker",
        high: "High",
        medium: "Medium",
        low: "Low",
      }[v] || "—"
    );
  }

  function frequencyLabel(v) {
    return (
      {
        always: "Always",
        often: "Often",
        sometimes: "Sometimes",
        rare: "Rare",
      }[v] || "—"
    );
  }

  function scopeLabel(v) {
    return (
      {
        single: "Single",
        many: "Many",
        all: "All",
      }[v] || "—"
    );
  }

  function recommendSeverityPriority({ impact, frequency, scope }) {
    // Base severity primarily from impact
    let severity = "Average";
    if (impact === "blocker") severity = "Critical";
    if (impact === "high") severity = "Major";
    if (impact === "medium") severity = "Average";
    if (impact === "low") severity = "Minor";

    // Frequency can bump or lower urgency. Scope can bump.
    const freqWeight = { always: 2, often: 1, sometimes: 0, rare: -1 }[frequency] ?? 0;
    const scopeWeight = { single: 0, many: 1, all: 2 }[scope] ?? 0;

    // Compute priority score. Higher => more urgent.
    // impactWeight roughly aligned with severity
    const impactWeight = { blocker: 4, high: 3, medium: 2, low: 1 }[impact] ?? 1;
    const score = impactWeight * 2 + freqWeight + scopeWeight;

    let priority = "P3";
    if (score >= 10) priority = "P0";
    else if (score >= 8) priority = "P1";
    else if (score >= 6) priority = "P2";
    else priority = "P3";

    // Fine-tune severity with extreme frequency/scope
    if (impact === "high" && (frequency === "always" || scope === "all")) severity = "Critical";
    if (impact === "medium" && frequency === "always" && scope !== "single") severity = "Major";
    if (impact === "low" && frequency === "rare") severity = "Minor";

    const reason = buildReason({ impact, frequency, scope, severity, priority });

    return { severity, priority, reason };
  }

  function buildReason({ impact, frequency, scope, severity, priority }) {
    const impactTxt =
      impact === "blocker"
        ? "блокирует ключевой сценарий"
        : impact === "high"
          ? "сильно влияет на функциональность (возможен workaround)"
          : impact === "medium"
            ? "умеренно влияет на сценарий/часть функциональности"
            : "косметическое/низкое влияние";

    const freqTxt =
      frequency === "always"
        ? "воспроизводится всегда"
        : frequency === "often"
          ? "воспроизводится часто"
          : frequency === "sometimes"
            ? "воспроизводится иногда"
            : "воспроизводится редко";

    const scopeTxt =
      scope === "all"
        ? "затрагивает всех пользователей/системно"
        : scope === "many"
          ? "затрагивает многих пользователей/ключевой поток"
          : "локально/в рамках одного сценария";

    return `${impactTxt}, ${freqTxt}, ${scopeTxt}. Поэтому: Severity ${severity}, Priority ${priority}.`;
  }

  /* ==========================================================
     MODULE 4: Metrics calculators
  ========================================================== */
  $("#passRateForm")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const form = $("#passRateForm");
    clearFormErrors(form);

    const totalRaw = $("#mTotal").value;
    const passedRaw = $("#mPassed").value;

    let ok = true;
    const total = clampInt(totalRaw, 0);
    const passed = clampInt(passedRaw, 0);

    if (!Number.isFinite(+totalRaw) || totalRaw === "") {
      setFieldError(form, "mTotal", "Total Tests: обязательное поле");
      ok = false;
    }
    if (!Number.isFinite(+passedRaw) || passedRaw === "") {
      setFieldError(form, "mPassed", "Passed: обязательное поле");
      ok = false;
    }
    if (ok && total <= 0) {
      setFieldError(form, "mTotal", "Total Tests должен быть > 0");
      ok = false;
    }
    if (ok && passed > total) {
      setFieldError(form, "mPassed", "Passed не может быть больше Total Tests");
      ok = false;
    }
    if (!ok) {
      toast("Проверь значения");
      return;
    }

    const blocked = clampInt($("#mBlocked").value, 0);
    let failed = $("#mFailed").value === "" ? null : clampInt($("#mFailed").value, 0);

    if (failed === null) {
      // infer: executed = total - blocked; failed = executed - passed
      const executed = Math.max(0, total - blocked);
      failed = Math.max(0, executed - passed);
      $("#mFailed").value = String(failed);
    }

    // If user provided failed, we still compute executed accordingly:
    const executed = Math.max(0, total - blocked);
    const passRate = pct(passed, executed);
    const failRate = pct(failed, executed);
    const execRate = pct(executed, total);

    $("#outPass").textContent = formatPct(passRate);
    $("#outFail").textContent = formatPct(failRate);
    $("#outExec").textContent = formatPct(execRate);

    toast("Метрики посчитаны");
  });

  $("#passResetBtn")?.addEventListener("click", () => {
    $("#passRateForm")?.reset();
    $("#outPass").textContent = "—";
    $("#outFail").textContent = "—";
    $("#outExec").textContent = "—";
    toast("Сброшено");
  });

  $("#defectsForm")?.addEventListener("submit", (e) => {
    e.preventDefault();

    const c = clampInt($("#dCritical").value, 0);
    const m = clampInt($("#dMajor").value, 0);
    const a = clampInt($("#dAverage").value, 0);
    const mi = clampInt($("#dMinor").value, 0);
    const en = clampInt($("#dEnh").value, 0);

    const total = c + m + a + mi + en;

    $("#outDefTotal").textContent = total ? String(total) : "0";
    $("#outDefCrit").textContent = total ? formatPct(pct(c, total)) : "0.00%";
    $("#outDefMaj").textContent = total ? formatPct(pct(m, total)) : "0.00%";
    $("#outDefOther").textContent = total ? formatPct(pct(a + mi, total)) : "0.00%";

    toast("Распределение дефектов посчитано");
  });

  $("#defResetBtn")?.addEventListener("click", () => {
    $("#defectsForm")?.reset();
    $("#dCritical").value = "0";
    $("#dMajor").value = "0";
    $("#dAverage").value = "0";
    $("#dMinor").value = "0";
    $("#dEnh").value = "0";

    $("#outDefTotal").textContent = "—";
    $("#outDefCrit").textContent = "—";
    $("#outDefMaj").textContent = "—";
    $("#outDefOther").textContent = "—";
    toast("Сброшено");
  });

  /* ==========================================================
     MODULE 5: Notes Manager (CRUD + search + localStorage)
  ========================================================== */
  const noteForm = $("#noteForm");
  const notesList = $("#notesList");
  const notesSearch = $("#notesSearch");
  const notesFilter = $("#notesFilter");
  const noteCancelEditBtn = $("#noteCancelEditBtn");

  let editingNoteId = null;

  noteForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    clearFormErrors(noteForm);

    const ok =
      validateRequiredText(noteForm, "noteTitle", { min: 3, label: "Заголовок" }) &
      validateRequiredText(noteForm, "noteBody", { min: 5, label: "Текст" });

    if (!ok) {
      toast("Заполни заголовок и текст");
      return;
    }

    const title = $("#noteTitle").value.trim();
    const tag = ($("#noteTag").value || "").trim();
    const level = $("#noteLevel").value;
    const body = $("#noteBody").value.trim();

    if (editingNoteId) {
      const n = state.notes.find((x) => x.id === editingNoteId);
      if (!n) {
        toast("Заметка не найдена");
        return;
      }
      n.title = title;
      n.tag = tag;
      n.level = level;
      n.body = body;
      n.updatedAt = new Date().toISOString();

      editingNoteId = null;
      noteCancelEditBtn.disabled = true;
      $("#noteSaveBtn").textContent = "Сохранить";

      toast("Заметка обновлена");
    } else {
      const note = {
        id: uid("n"),
        title,
        tag,
        level,
        body,
        createdAt: new Date().toISOString(),
        updatedAt: null,
      };
      state.notes.unshift(note);
      toast("Заметка добавлена");
    }

    saveJson(LS.notes, state.notes);
    noteForm.reset();
    renderNotes();
    refreshStats();
  });

  noteCancelEditBtn?.addEventListener("click", () => {
    editingNoteId = null;
    noteForm.reset();
    clearFormErrors(noteForm);
    noteCancelEditBtn.disabled = true;
    $("#noteSaveBtn").textContent = "Сохранить";
    toast("Редактирование отменено");
  });

  notesSearch?.addEventListener("input", renderNotes);
  notesFilter?.addEventListener("change", renderNotes);

  $("#clearNotesBtn")?.addEventListener("click", () => {
    if (!confirm("Очистить все заметки?")) return;
    state.notes = [];
    saveJson(LS.notes, state.notes);
    renderNotes();
    refreshStats();
    toast("Заметки очищены");
  });

  function levelBadge(level) {
    if (level === "critical") return `<span class="badge" style="border-color:rgba(239,68,68,.35);background:rgba(239,68,68,.12)">Critical</span>`;
    if (level === "important") return `<span class="badge" style="border-color:rgba(245,158,11,.35);background:rgba(245,158,11,.12)">Important</span>`;
    return `<span class="badge">Normal</span>`;
  }

  function renderNotes() {
    if (!notesList) return;

    const qGlobal = getGlobalQuery();
    const qLocal = (notesSearch?.value || "").trim().toLowerCase();
    const lvl = notesFilter?.value || "all";

    const items = state.notes.filter((n) => {
      if (lvl !== "all" && n.level !== lvl) return false;

      const hay = `${n.title} ${n.tag} ${n.body}`.toLowerCase();
      if (qGlobal && !hay.includes(qGlobal)) return false;
      if (qLocal && !hay.includes(qLocal)) return false;

      return true;
    });

    notesList.innerHTML = "";

    if (!items.length) {
      notesList.innerHTML = `<div class="muted">Заметок пока нет. Добавь слева.</div>`;
      return;
    }

    for (const n of items) {
      const el = document.createElement("div");
      el.className = "item";
      el.innerHTML = `
        <div class="item__top">
          <div>
            <div class="item__title">${escapeHtml(n.title)}</div>
            <div class="item__meta">
              ${escapeHtml(n.tag || "—")} •
              ${new Date(n.updatedAt || n.createdAt).toLocaleString()}
              ${n.updatedAt ? '<span class="muted">(updated)</span>' : ""}
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end">
            ${levelBadge(n.level)}
            ${n.tag ? `<span class="badge badge--info">#${escapeHtml(n.tag)}</span>` : ""}
          </div>
        </div>

        <div class="item__body">${escapeHtml(n.body)}</div>

        <div class="item__actions">
          <button class="iconBtn" data-act="edit">Редактировать</button>
          <button class="iconBtn" data-act="copy">Копировать</button>
          <button class="iconBtn iconBtn--danger" data-act="del">Удалить</button>
        </div>
      `;

      el.addEventListener("click", async (ev) => {
        const btn = ev.target.closest("button[data-act]");
        if (!btn) return;
        const act = btn.dataset.act;

        if (act === "del") {
          state.notes = state.notes.filter((x) => x.id !== n.id);
          saveJson(LS.notes, state.notes);
          renderNotes();
          refreshStats();
          toast("Удалено");
        }

        if (act === "copy") {
          const text = `# ${n.title}\n${n.tag ? `Tag: ${n.tag}\n` : ""}${n.body}`;
          try {
            await navigator.clipboard.writeText(text);
            toast("Скопировано");
          } catch {
            toast("Не удалось скопировать");
          }
        }

        if (act === "edit") {
          editingNoteId = n.id;
          $("#noteTitle").value = n.title;
          $("#noteTag").value = n.tag || "";
          $("#noteLevel").value = n.level;
          $("#noteBody").value = n.body;

          $("#noteSaveBtn").textContent = "Обновить";
          noteCancelEditBtn.disabled = false;
          clearFormErrors(noteForm);

          toast("Режим редактирования");
          // scroll to form on mobile
          noteForm.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });

      notesList.appendChild(el);
    }
  }

  /* ------------------------------
     Stats
  ------------------------------ */
  function refreshStats() {
    $("#statChecklist").textContent = String(state.checklist.length);
    $("#statNotes").textContent = String(state.notes.length);
    $("#statBugs").textContent = String(state.bugDrafts.length);
  }

  /* ------------------------------
     Initial render
  ------------------------------ */
  function renderAll() {
    renderBugDrafts();
    renderChecklist();
    renderNotes();
    refreshStats();
    updateChecklistProgress();
  }

  renderAll();
  setRoute("bug-generator");
})();
