const states = new WeakMap();
const editingType = /^(?:insert(?:Text|CompositionText|FromComposition|FromPaste|FromPasteAsQuotation|FromDrop|FromYank|Transpose)|delete[A-Z]\w*|historyUndo|historyRedo)$/;
let watching = false;

function restore(input, state) {
  if (input.value !== state.value) input.value = state.value;
}

function bind(input) {
  const existing = states.get(input);
  if (existing) return existing;

  const state = {value: ""};
  states.set(input, state);
  input.autocomplete = "off";
  input.spellcheck = false;
  input.setAttribute("autocorrect", "off");
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("data-lpignore", "true");
  input.setAttribute("data-1p-ignore", "true");
  input.setAttribute("data-bwignore", "true");
  if (input.id) input.name = "lab_query_" + input.id;

  const reconcile = () => restore(input, state);
  for (const event of ["beforeinput", "change", "focus", "blur"]) {
    input.addEventListener(event, reconcile, true);
  }
  input.addEventListener("input", event => {
    const isAutofill = input.matches(":is(:autofill, :-webkit-autofill)");
    const isEditing = editingType.test(event.inputType || "") || event.isComposing;
    const isClear = input.value === "" && document.activeElement === input;
    if (event.isTrusted && !isAutofill && (isEditing || isClear)) {
      state.value = input.value;
      return;
    }
    reconcile();
    event.stopImmediatePropagation();
  }, true);
  input.form?.addEventListener("reset", () => {
    state.value = "";
    reconcile();
  });
  reconcile();
  return state;
}

export function readSearchValue(input) {
  if (!input) return "";
  const state = bind(input);
  restore(input, state);
  return state.value;
}

export function clearSearchValue(input) {
  if (!input) return;
  const state = bind(input);
  state.value = "";
  restore(input, state);
}

export function guardSearchInputs() {
  if (watching) return;
  watching = true;
  // Browsers and password managers can also write a value without firing an event.
  const reconcile = () => {
    if (document.hidden) return;
    document.querySelectorAll('input[type="search"]').forEach(readSearchValue);
  };
  window.addEventListener("pageshow", reconcile);
  document.addEventListener("visibilitychange", reconcile);
  setInterval(reconcile, 500);
  reconcile();
}
