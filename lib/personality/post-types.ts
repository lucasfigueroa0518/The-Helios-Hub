/** The lab's post shapes, without the posts themselves, so client code can use them without bundling the JSON. */
export const LAB_POST_TYPES = ['Reels', 'Morning Download', 'Explainers', 'Carousels', 'Samples'] as const;
export type LabPostType = (typeof LAB_POST_TYPES)[number];
export type LabPost = { id: string; type: LabPostType; date: string; permalink: string | null; caption: string; copy: string };

export const postTitle = (post: LabPost) => post.copy.split('\n')[0]!.slice(0, 90);
