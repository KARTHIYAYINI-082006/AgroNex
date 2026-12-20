import { useTranslation } from "react-i18next";
import { LogWork } from "./MechViews";

export default function MechLog() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mb-4 font-display text-[28px] font-semibold tracking-tight">{t("mech.tab_log")}</h1>
      <LogWork />
    </div>
  );
}
