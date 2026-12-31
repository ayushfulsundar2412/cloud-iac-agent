import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { AppShell } from "./app/AppShell";
import { ConnectPage } from "./app/ConnectPage";
import { AppNotFound, SettingsPage, TerraformPage } from "./app/pages";
import { ScanDetailPage } from "./app/ScanDetailPage";
import { ScansPage } from "./app/ScansPage";
import { PATHS } from "./lib/paths";
import { Landing } from "./public/Landing";
import { Faq, HowItWorks, Privacy, PublicNotFound, Security, Terms } from "./public/InfoPages";
import { PublicLayout } from "./public/PublicLayout";
import { RequestAccessPage } from "./public/RequestAccessPage";

// The public website (landing, how it works, security, FAQ, request access, privacy, terms)
// and the web app under /app. Unknown addresses show "Not found" in the layout they belong to.
export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path={PATHS.app} element={<AppShell />}>
          <Route index element={<Navigate to={PATHS.appConnect} replace />} />
          <Route path="connect" element={<ConnectPage />} />
          <Route path="scans" element={<ScansPage />} />
          <Route path="scans/:id" element={<ScanDetailPage />} />
          <Route path="terraform" element={<TerraformPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<AppNotFound />} />
        </Route>
        <Route element={<PublicLayout />}>
          <Route path={PATHS.home} element={<Landing />} />
          <Route path={PATHS.howItWorks} element={<HowItWorks />} />
          <Route path={PATHS.security} element={<Security />} />
          <Route path={PATHS.faq} element={<Faq />} />
          <Route path={PATHS.requestAccess} element={<RequestAccessPage />} />
          <Route path={PATHS.privacy} element={<Privacy />} />
          <Route path={PATHS.terms} element={<Terms />} />
          <Route path="*" element={<PublicNotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
