import { useTranslation } from "react-i18next";
import { ServiceDue } from "./MechViews";

export default function MechService() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mb-4 font-display text-[28px] font-semibold tracking-tight">{t("mech.tab_service")}</h1>
      <ServiceDue />
    </div>
  );
}
