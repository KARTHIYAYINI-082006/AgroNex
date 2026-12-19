import { useTranslation } from "react-i18next";
import { LogWork } from "./MechViews";

export default function MechLog() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold">{t("mech.tab_log")}</h1>
      <LogWork />
    </div>
  );
}
