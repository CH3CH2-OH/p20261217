export function roleStatusText(role) {
  if (!role?.published) return '草稿'
  return role.active ? '已发布 · 当前在播' : '已发布'
}
