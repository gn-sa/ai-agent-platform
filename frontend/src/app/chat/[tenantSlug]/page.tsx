import { ChatWidget } from "@/components/ChatWidget";

interface ChatPageProps {
  params: Promise<{ tenantSlug: string }>;
}

export default async function ChatPage({ params }: ChatPageProps) {
  const { tenantSlug } = await params;
  return <ChatWidget tenantSlug={tenantSlug} />;
}
