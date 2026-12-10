import {
  SENDER_IDENTITY_LABELS,
  type SenderIdentitySlug,
} from '@/lib/agentmail-inboxes';

export function CampaignTitle({
  name,
  senderIdentitySlug,
}: {
  name: string;
  senderIdentitySlug?: SenderIdentitySlug | null;
}) {
  const sender = senderIdentitySlug ? SENDER_IDENTITY_LABELS[senderIdentitySlug] : null;
  return (
    <h1 className="hx-title ox-title">
      {name}
      {sender ? <span className="ox-title__meta">{sender}</span> : null}
    </h1>
  );
}
