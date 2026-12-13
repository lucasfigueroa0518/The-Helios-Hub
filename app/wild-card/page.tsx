import { ContentTypePage } from '@/components/content-type/ContentTypePage';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Wild Card', robots: { index: false, follow: false } };

/** `/wild-card?tab=settings` opens the pool on its Settings tab (the AI Drama page pattern). */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  return <ContentTypePage vertical="wild_card" openSettings={tab === 'settings'} />;
}
