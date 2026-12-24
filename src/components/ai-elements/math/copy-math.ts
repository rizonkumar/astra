/** On a formula's element: what it was written as. */
export const MATH_SOURCE = "data-math";

const formulaAt = (node: Node) =>
  (node instanceof Element ? node : node.parentElement)?.closest(
    `[${MATH_SOURCE}]`,
  );

const onCopy = (event: ClipboardEvent) => {
  const selection = window.getSelection();
  if (
    event.defaultPrevented ||
    !event.clipboardData ||
    !selection ||
    selection.isCollapsed ||
    (event.target instanceof Element &&
      event.target.closest("input, textarea, [contenteditable]"))
  ) {
    return;
  }
  const range = selection.getRangeAt(0).cloneRange();
  // Part of a formula is no formula: take all of it.
  const first = formulaAt(range.startContainer);
  const last = formulaAt(range.endContainer);
  if (first) range.setStartBefore(first);
  if (last) range.setEndAfter(last);
  const copy = document.createElement("div");
  copy.append(range.cloneContents());
  const formulas = copy.querySelectorAll<HTMLElement>(`[${MATH_SOURCE}]`);
  if (formulas.length === 0) return;
  for (const formula of formulas) {
    const source = document.createElement(
      formula.dataset.mathDisplay === undefined ? "span" : "div",
    );
    source.style.whiteSpace = "pre-wrap";
    source.textContent = formula.getAttribute(MATH_SOURCE);
    formula.replaceWith(source);
  }
  // `innerText` keeps the line breaks, but only of what is laid out.
  copy.setAttribute("aria-hidden", "true");
  copy.style.cssText = "position:fixed;left:-10000px;top:0;width:800px";
  document.body.append(copy);
  event.clipboardData.setData("text/plain", copy.innerText);
  event.clipboardData.setData("text/html", copy.innerHTML);
  copy.remove();
  event.preventDefault();
};

/** Text copied from a page has its formulas as they were written. */
export const copyFormulasAsSource = () =>
  // Adding the same listener again does nothing.
  document.addEventListener("copy", onCopy);
