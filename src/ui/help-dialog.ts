// Help as a window on top of the form, so nothing typed gets lost. The link to the help page stays as a
// fallback (it opens a new tab) for browsers without <dialog> and for opening it on purpose in a tab.

import { byId } from './dom';

export function setUpHelpDialog(): void {
  const dialog = byId<HTMLDialogElement>('help-dialog');
  const body = byId('help-body');
  if (typeof dialog.showModal !== 'function') return;

  byId('help-link').addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    dialog.showModal();
    body.scrollTop = 0;
    // An own history entry: the back button closes the window instead of leaving the form.
    history.pushState({ help: true }, '');
  });
  window.addEventListener('popstate', () => {
    if (dialog.open) dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (history.state?.help) history.back();
  });
  byId('help-close').addEventListener('click', () => dialog.close());
  // A click next to the window (the content fills the whole dialog element).
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
  // Jump marks scroll inside the window and leave the address alone.
  body.addEventListener('click', (e) => {
    const id = (e.target as Element).closest('a[href^="#"]')?.getAttribute('href')?.slice(1);
    if (!id) return;
    e.preventDefault();
    byId(id).scrollIntoView();
  });
}
