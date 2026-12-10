import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { CampaignCapacityControl } from '@/app/campaigns/[id]/campaign-capacity';
import { CampaignUploads } from '@/app/campaigns/[id]/campaign-uploads';
import { CampaignTagsHeader } from '@/app/campaigns/[id]/campaign-tags-header';
import { campaignHasDraftingWorkspace, campaignHasReviewableData } from '@/lib/campaign-review';
import { getCampaign } from '@/lib/campaigns';
import { displayNameFromEmail, getSession } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect('/');

  const { id } = await params;
  const campaign = await getCampaign(session.userId, id);
  if (!campaign) notFound();
  if (campaign.kind === 'auto') redirect(`/campaigns/${id}/prospect`);
  const [reviewEnabled, draftEnabled] = await Promise.all([
    campaign.needs_enrichment ? campaignHasReviewableData(id) : Promise.resolve(false),
    campaignHasDraftingWorkspace(id),
  ]);

  return (
    <main className="ox-page" key={id}>
      <header className="hx-glow ox-head">
        <div className="ox-head__main">
          <nav className="ox-crumbs" aria-label="Breadcrumb">
            <Link href="/hub">Outreach Hub</Link>
            <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{campaign.name}</span>
          </nav>
          <h1 className="hx-title">{campaign.name}</h1>
          <p className="ox-meta">{campaign.lead_count} leads · {campaign.status}</p>
          <CampaignTagsHeader campaignId={campaign.id} initialTags={campaign.tags} initialTagDetails={campaign.tag_details} />
        </div>
        <CampaignCapacityControl
          campaignId={campaign.id}
          senderIdentitySlug={campaign.sender_identity_slug}
          initialPct={campaign.delivery_settings.capacity_pct}
          legacyDailyCount={campaign.delivery_settings.max_new_leads_per_day ?? campaign.emails_per_day}
        />
      </header>
      <CampaignUploads
        key={id}
        campaignId={campaign.id}
        needsEnrichment={campaign.needs_enrichment}
        reviewEnabledInitial={reviewEnabled}
        draftEnabledInitial={draftEnabled}
        defaultDisplayName={displayNameFromEmail(session.email)}
        defaultWorkEmail={session.email}
      />
    </main>
  );
}
