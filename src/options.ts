// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Markus Weimer
import type { Rule } from "./rules";
import { loadConfig, saveConfig, validateRule, validateRules } from "./storage";

/** In-memory editing model; persisted only when the user clicks Save. */
let model: Rule[] = [];

const body = document.getElementById("rules-body") as HTMLTableSectionElement;
const emptyState = document.getElementById("empty-state") as HTMLParagraphElement;
const addBtn = document.getElementById("add-rule") as HTMLButtonElement;
const saveBtn = document.getElementById("save") as HTMLButtonElement;
const statusEl = document.getElementById("status") as HTMLSpanElement;

function setStatus(text: string, kind: "ok" | "err" | "" = ""): void {
  statusEl.textContent = text;
  statusEl.className = kind ? `status ${kind}` : "status";
}

function updateSaveState(): void {
  saveBtn.disabled = !validateRules(model);
}

/** Apply validation styling/messages to a single row for its current rule. */
function validateRow(row: HTMLTableRowElement, rule: Rule): void {
  const { errors } = validateRule(rule);
  const patternInput = row.querySelector<HTMLInputElement>(".input-pattern")!;
  const fromInput = row.querySelector<HTMLInputElement>(".input-from")!;
  const patternErr = row.querySelector<HTMLElement>(".error-pattern")!;
  const fromErr = row.querySelector<HTMLElement>(".error-from")!;

  patternInput.classList.toggle("invalid", Boolean(errors.pattern));
  patternErr.textContent = errors.pattern ?? "";
  fromInput.classList.toggle("invalid", Boolean(errors.from));
  fromErr.textContent = errors.from ?? "";
}

function makeIconButton(label: string, title: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "icon-btn";
  btn.textContent = label;
  btn.title = title;
  return btn;
}

function renderRow(rule: Rule, index: number): HTMLTableRowElement {
  const row = document.createElement("tr");

  // Order controls
  const orderTd = document.createElement("td");
  orderTd.className = "col-order";
  const orderWrap = document.createElement("div");
  orderWrap.className = "order-controls";
  const upBtn = makeIconButton("▲", "Move up");
  const downBtn = makeIconButton("▼", "Move down");
  upBtn.disabled = index === 0;
  downBtn.disabled = index === model.length - 1;
  upBtn.addEventListener("click", () => moveRule(index, -1));
  downBtn.addEventListener("click", () => moveRule(index, 1));
  orderWrap.append(upBtn, downBtn);
  orderTd.appendChild(orderWrap);

  // Pattern
  const patternTd = document.createElement("td");
  const patternInput = document.createElement("input");
  patternInput.type = "text";
  patternInput.className = "input-pattern";
  patternInput.value = rule.pattern;
  patternInput.placeholder = "*@example.com";
  const patternErr = document.createElement("div");
  patternErr.className = "field-error error-pattern";
  patternInput.addEventListener("input", () => {
    model[index].pattern = patternInput.value;
    validateRow(row, model[index]);
    updateSaveState();
  });
  patternTd.append(patternInput, patternErr);

  // From
  const fromTd = document.createElement("td");
  const fromInput = document.createElement("input");
  fromInput.type = "text";
  fromInput.className = "input-from";
  fromInput.value = rule.from;
  fromInput.placeholder = "me@example.com";
  const fromErr = document.createElement("div");
  fromErr.className = "field-error error-from";
  fromInput.addEventListener("input", () => {
    model[index].from = fromInput.value;
    validateRow(row, model[index]);
    updateSaveState();
  });
  fromTd.append(fromInput, fromErr);

  // Subdomains
  const subTd = document.createElement("td");
  subTd.className = "col-sub";
  const subInput = document.createElement("input");
  subInput.type = "checkbox";
  subInput.checked = Boolean(rule.matchSubdomains);
  subInput.addEventListener("change", () => {
    model[index].matchSubdomains = subInput.checked;
  });
  subTd.appendChild(subInput);

  // Delete
  const actionsTd = document.createElement("td");
  actionsTd.className = "col-actions";
  const delBtn = makeIconButton("✕", "Delete rule");
  delBtn.addEventListener("click", () => deleteRule(index));
  actionsTd.appendChild(delBtn);

  row.append(orderTd, patternTd, fromTd, subTd, actionsTd);
  validateRow(row, rule);
  return row;
}

function render(): void {
  body.textContent = "";
  model.forEach((rule, i) => body.appendChild(renderRow(rule, i)));
  emptyState.hidden = model.length > 0;
  updateSaveState();
}

function addRule(): void {
  model.push({ pattern: "", from: "", matchSubdomains: false });
  render();
  setStatus("");
  // Focus the pattern input of the newly added row.
  const last = body.lastElementChild?.querySelector<HTMLInputElement>(".input-pattern");
  last?.focus();
}

function deleteRule(index: number): void {
  model.splice(index, 1);
  render();
  setStatus("");
}

function moveRule(index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= model.length) return;
  const [moved] = model.splice(index, 1);
  model.splice(target, 0, moved);
  render();
  setStatus("");
}

async function save(): Promise<void> {
  if (!validateRules(model)) return;
  saveBtn.disabled = true;
  try {
    await saveConfig({ version: 1, rules: model });
    setStatus("Saved ✓", "ok");
  } catch (err) {
    console.error(err);
    setStatus("Failed to save", "err");
  } finally {
    updateSaveState();
  }
}

async function init(): Promise<void> {
  const config = await loadConfig();
  // Clone so edits don't mutate the loaded object identity.
  model = config.rules.map((r) => ({ ...r }));
  render();
}

addBtn.addEventListener("click", addRule);
saveBtn.addEventListener("click", save);

void init();
