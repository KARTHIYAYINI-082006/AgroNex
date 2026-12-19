import { useTranslation } from "react-i18next";
import { BreakdownList } from "./MechViews";

export default function MechAlerts() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold">{t("mech.tab_alerts")}</h1>
      <BreakdownList />
    </div>
  );
}
