export const integrationKinds = ['Plugin', 'MCP server', 'Service'] as const
export type Integration = {
  name: string
  kind: (typeof integrationKinds)[number]
  agent: string
  tracked: boolean
}

export const integrationKey = 'office.integrations.v1'
export function validName(name: unknown): name is string {
  return typeof name === 'string' && /^[@\p{L}\d][\p{L}\d@._ /+()-]{0,79}$/u.test(name)
    && !name.includes('//') && !/(?:^|[-_ /])(?:sk-|gh[pousr]_|github_pat_|glpat-|Bearer |AKIA|xox[baprs]-|hf_|npm_|AIza|eyJ)|[a-z0-9]{24}/i.test(name)
}

export function loadIntegrations(): Integration[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(integrationKey) || '[]')
    if (Array.isArray(value)) return value.filter(item => item && validName(item.name) &&
      integrationKinds.includes(item.kind) && typeof item.agent === 'string' && typeof item.tracked === 'boolean')
  } catch { /* An unreadable browser preference must not affect dispatch. */ }
  return []
}
