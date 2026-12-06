/* Navigation for the browser tests: FIELD is the "look" view; everything else is
   reached through the DESK list (as on the phone). how = "click" or "tap". */
export async function goTo(page, view, how = "click") {
  const act = (sel) => (how === "tap" ? page.tap(sel) : page.click(sel));
  if (view === "look" || view === "field") return act('.nav-btn[data-view="look"]');
  await act('.nav-btn[data-view="desk"]');
  if (view === "desk") return;
  await act('#view-desk .desk-item[data-desk="' + view + '"]');
}
