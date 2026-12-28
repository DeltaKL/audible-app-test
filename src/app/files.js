// Gets files out of the app: to the downloads, or through Android's share menu.

const make = (name, text, type) => new File([text], name, { type });

/** True if this phone can send files with the share menu. */
export function canSendFiles() {
  try {
    return navigator.canShare?.({ files: [make('test.txt', 'test', 'text/plain')] }) ?? false;
  } catch {
    return false;
  }
}

/** Opens the share menu. False if the person cancelled. */
export async function sendFile(name, text /* or a Blob */, type) {
  try {
    await navigator.share({ files: [make(name, text, type)] });
    return true;
  } catch (e) {
    if (e.name === 'AbortError') return false;
    throw new Error('Sending did not work. Save the file on this phone instead.');
  }
}

/** Puts the file in the downloads. */
export async function saveFile(name, text, type) {
  const url = URL.createObjectURL(make(name, text, type));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
