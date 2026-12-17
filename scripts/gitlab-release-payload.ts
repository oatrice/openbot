export type ReleaseLink = {
  name: string;
  url: string;
  linkType: string;
};

export function buildReleasePayload(input: {
  tag: string;
  version: string;
  notes: string;
  links: ReleaseLink[];
}): string {
  return JSON.stringify({
    tag_name: input.tag,
    name: `OpenBot ${input.version}`,
    description: input.notes,
    assets: {
      links: input.links.map((link) => ({
        name: link.name,
        url: link.url,
        link_type: link.linkType,
      })),
    },
  });
}
