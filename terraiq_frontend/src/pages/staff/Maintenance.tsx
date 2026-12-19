import * as React from "react";
import { useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PageHeader, Tabs } from "@/components/ui/misc";
import { BreakdownList, LogWork, PartsStock, Records, ServiceDue } from "@/pages/mechanic/MechViews";

export default function Maintenance() {
  const { t } = useTranslation();
  const search = useSearch({ strict: false }) as { tab?: string };
  const [tab, setTab] = React.useState(search.tab ?? "breakdowns");
  React.useEffect(() => { if (search.tab) setTab(search.tab); }, [search.tab]);
  return (
    <div>
      <PageHeader title={t("nav.maintenance")} subtitle={t("mech.subtitle")} />
      <Tabs value={tab} onValueChange={setTab} tabs={["breakdowns", "service", "log", "records", "parts"].map((x) => ({ value: x, label: t(`mech.page_${x}`) }))} />
      {tab === "breakdowns" && <BreakdownList staffView />}
      {tab === "service" && <ServiceDue />}
      {tab === "log" && <div className="max-w-2xl"><LogWork /></div>}
      {tab === "records" && <Records />}
      {tab === "parts" && <PartsStock />}
    </div>
  );
}
