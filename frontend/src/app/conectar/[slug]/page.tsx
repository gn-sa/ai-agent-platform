import { PublicCalendarConnect } from "@/components/PublicCalendarConnect";

interface ConnectCalendarPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    token?: string | string[];
    status?: string | string[];
  }>;
}

function readSingleParam(value: string | string[] | undefined): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === "string") {
    return value[0];
  }
  return undefined;
}

export default async function ConnectCalendarPage({
  params,
  searchParams
}: ConnectCalendarPageProps) {
  const { slug } = await params;
  const query = await searchParams;
  const token = readSingleParam(query.token);
  const status = readSingleParam(query.status);

  return <PublicCalendarConnect slug={slug} token={token} oauthStatus={status} />;
}
