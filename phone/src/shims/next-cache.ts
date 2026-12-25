// On the web this tells the server which screens to rebuild. In the phone app the screen that is
// showing is rebuilt after every change anyway (see runtime/actions.ts), so there is nothing to do.
export function revalidatePath(...ignored: unknown[]): void {
  void ignored;
}
export function revalidateTag(...ignored: unknown[]): void {
  void ignored;
}
