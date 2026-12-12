/** A confirmation is bound to one exact input snapshot and consumed synchronously.
 * React mutation state alone cannot guard same-render taps. After success or
 * failure, only a fresh explicit confirmation can authorize another attempt.
 */
export function createDecisionConfirmation() {
  let armed: string | null = null;
  let pending = false;
  return {
    arm(key: string) { if (!pending) armed = key; },
    invalidate() { armed = null; },
    begin(key: string): boolean {
      if (pending || armed !== key) return false;
      armed = null;
      pending = true;
      return true;
    },
    finish() { pending = false; armed = null; },
    isPending: () => pending,
  };
}
