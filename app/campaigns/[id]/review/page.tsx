import Link from 'next/link';
import { ChevronRight, Loader2 } from 'lucide-react';

import { notFound, redirect } from 'next/navigation';

import { CampaignCapacityControl } from '@/app/campaigns/[id]/campaign-capacity';
import { CampaignTabs } from '@/app/campaigns/[id]/campaign-tabs';

import { ReviewTable } from '@/app/campaigns/[id]/review/review-table';

import { ReplaceSheet } from '@/app/campaigns/[id]/review/replace-sheet';

import { countActiveEnrichmentRuns, loadCampaignSheetRows } from '@/lib/campaign-sheet';

import { campaignHasDraftingWorkspace, campaignHasReviewableData } from '@/lib/campaign-review';

import { getCampaign } from '@/lib/campaigns';

import { GoToDraftingButton } from '@/app/campaigns/[id]/review/go-to-drafting-button';
import { getSession, displayNameFromEmail } from '@/lib/session';

import { syncCampaignSheet } from '@/lib/sheet-sync';

export const dynamic = 'force-dynamic';

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {

  const session = await getSession();

  if (!session) redirect('/');

  const { id } = await params;

  const campaign = await getCampaign(session.userId, id);

  if (!campaign) notFound();

  if (!campaign.needs_enrichment) {
    const hasDraft = await campaignHasDraftingWorkspace(id);
    redirect(hasDraft ? `/campaigns/${id}/draft` : `/campaigns/${id}`);
  }

  await syncCampaignSheet(id);



  const [reviewEnabled, activeRuns, initialRows] = await Promise.all([

    campaignHasReviewableData(id),

    countActiveEnrichmentRuns(id),

    loadCampaignSheetRows(id, session.userId),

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
          <p className="ox-meta">{campaign.lead_count} leads on sheet{campaign.last_run_at ? ` · last run ${new Date(campaign.last_run_at).toLocaleDateString()}` : ''}</p>
        </div>
        <CampaignCapacityControl
          campaignId={campaign.id}
          senderIdentitySlug={campaign.sender_identity_slug}
          initialPct={campaign.delivery_settings.capacity_pct}
          legacyDailyCount={campaign.delivery_settings.max_new_leads_per_day ?? campaign.emails_per_day}
        />
      </header>

      <CampaignTabs
        key={`tabs-${id}`}
        campaignId={id}
        active="review"
        reviewEnabled={reviewEnabled}
        draftEnabled={reviewEnabled}
      />

      <div className="ox-toolbar">
        <div className="ox-actions">
          <a className="hx-btn" href={`/api/campaigns/${id}/sheet?format=csv`}>Export CSV</a>
          <a className="hx-btn hx-btn--primary" href={`/api/campaigns/${id}/sheet?format=xlsx`}>Export XLSX</a>
          <ReplaceSheet campaignId={id} />
        </div>
        {reviewEnabled ? (
          <GoToDraftingButton
            campaignId={id}
            campaignName={campaign.name}
            defaultDisplayName={displayNameFromEmail(session.email)}
            defaultWorkEmail={session.email}
          />
        ) : null}
      </div>

      {activeRuns > 0 && (
        <div className="ox-activity" role="status">
          <Loader2 size={14} strokeWidth={1.75} className="hx-spin" aria-hidden="true" />
          {activeRuns} run{activeRuns === 1 ? '' : 's'} still enriching — this table updates as files finish.
        </div>
      )}

      <ReviewTable
        key={id}
        campaignId={id}
        initialRows={initialRows}
        pollWhileEnriching={activeRuns > 0}
        pollWhileVerifying={initialRows.some((row) =>
          Boolean(row.email_primary)
          && ['direct', 'inferred', 'format_guess'].includes(row.email_status)
          && (!row.email_verification || row.email_verification === 'pending'))}
      />
    </main>
  );
}
