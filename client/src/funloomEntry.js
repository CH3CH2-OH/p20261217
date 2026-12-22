export function decideFunloomEntry({ forceFunloom, account }) {
  if (account?.chatToken) return 'ready'
  if (forceFunloom) return 'funloom'
  return 'login'
}
