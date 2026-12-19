import { useTranslation } from "react-i18next";
import { PartsStock } from "./MechViews";

export default function MechParts() {
  const { t } = useTranslation();
  return (
    <div>
      <h1 className="mb-3 text-xl font-semibold">{t("mech.tab_parts")}</h1>
      <PartsStock />
    </div>
  );
}
