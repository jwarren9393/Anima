export function AiBusyBanner({ status }: { status: string }) {
  if (!status) return null
  return (
    <div className="flex items-center gap-2 rounded-xl border border-anima-gold/30 bg-anima-gold/10 px-3 py-2 text-sm text-anima-gold">
      <span
        className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-anima-gold border-t-transparent"
        aria-hidden
      />
      <span>{status}</span>
    </div>
  )
}
