import { notFound } from "next/navigation";
import { AccountForm } from "@/components/account/AccountForm";

export default function AuthPage({ params, searchParams }: {
  params: { view: string };
  searchParams: { next?: string };
}) {
  if (params.view !== "sign-in" && params.view !== "sign-up") notFound();
  const destination = searchParams.next === "/pricing" ? "/pricing" : "/studio";
  return <main className="dp-account-page"><AccountForm initialMode={params.view} destination={destination} /></main>;
}
