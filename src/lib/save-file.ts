/** Long enough for the browser to have started the download. */
const REVOKE_DELAY_MS = 10_000;

/** Hands a file made in the page to the browser's downloads. */
export const saveFile = (file: Blob, name: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), REVOKE_DELAY_MS);
};
