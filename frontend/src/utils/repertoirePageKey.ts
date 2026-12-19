export function repertoirePageKey(repertoireId: string, session?: string | null) {
  return ['bilet-repertoire-page', repertoireId, 'markup-v2', session?.trim() || '__default__'] as const;
}
