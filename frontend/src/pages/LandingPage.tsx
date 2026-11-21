import BenefitGrid from "@/components/landing/BenefitGrid";
import FaqSection from "@/components/landing/FaqSection";
import HeroSection from "@/components/landing/HeroSection";
import TrustNote from "@/components/landing/TrustNote";
import WorkspaceSection from "@/components/landing/WorkspaceSection";

// Marketing page is a plain composition of self-contained sections. Vertical
// rhythm lives here so each section stays reusable and page spacing stays
// consistent with the rest of the app (same top offset as /profile).
export default function LandingPage() {
  return (
    <div className="pb-8 pt-8">
      <HeroSection />
      <BenefitGrid />
      <WorkspaceSection />
      <TrustNote />
      <FaqSection />
    </div>
  );
}
