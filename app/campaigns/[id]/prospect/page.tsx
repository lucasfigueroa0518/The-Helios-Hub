import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { CampaignCapacityControl } from '@/app/campaigns/[id]/campaign-capacity';
import { CampaignTagsHeader } from '@/app/campaigns/[id]/campaign-tags-header';
import { CampaignTitle } from '@/app/campaigns/[id]/campaign-title';
import { ProspectWorkspace } from '@/app/campaigns/[id]/prospect/prospect-workspace';
import { getCampaign } from '@/lib/campaigns';
import { displayNameFromEmail, getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect('/');

  const { id } = await params;
  const campaign = await getCampaign(session.userId, id);
  if (!campaign) notFound();
  if (campaign.kind !== 'auto') redirect(`/campaigns/${id}`);

  return (
    <main className="ox-page" key={id}>
      <header className="hx-glow ox-head">
        <div className="ox-head__main">
          <nav className="ox-crumbs" aria-label="Breadcrumb">
            <Link href="/hub">Outreach Hub</Link>
            <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>{campaign.name}</span>
          </nav>
          <CampaignTitle
            name={campaign.name}
            senderIdentitySlug={campaign.sender_identity_slug}
          />
          <p className="ox-meta">{campaign.lead_count} leads · Auto</p>
          <CampaignTagsHeader campaignId={campaign.id} initialTags={campaign.tags} initialTagDetails={campaign.tag_details} />
        </div>
        <CampaignCapacityControl
          campaignId={campaign.id}
          senderIdentitySlug={campaign.sender_identity_slug}
          initialPct={campaign.delivery_settings.capacity_pct}
          legacyDailyCount={campaign.delivery_settings.max_new_leads_per_day ?? campaign.emails_per_day}
        />
      </header>
      <ProspectWorkspace
        key={id}
        campaignId={id}
        defaultDisplayName={displayNameFromEmail(session.email)}
        defaultWorkEmail={session.email}
      />
    </main>
  );
}
