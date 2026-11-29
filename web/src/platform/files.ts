/** Spara en fil åt användaren (till exempel dataexport). På native byts det mot Filesystem/Share. */
export interface Files {
  save(filename: string, blob: Blob): void;
}

export const files: Files = {
  save(filename, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};
