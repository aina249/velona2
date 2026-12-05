import React, { lazy, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  RouterProvider,
  useRoute,
  matchPath,
  navigate,
  Link,
} from "./lib/router";
import { AuthProvider, useAuth, homeFor } from "./lib/auth";
import { ToastProvider, ConfirmProvider, Loading } from "./ui/kit";
import { applyTheme, useThemeSync } from "./lib/theme";
import { startLive, stopLive } from "./lib/live";
import { useUnread } from "./lib/unread";
import { usePublicContact } from "./lib/publicContact";
import { Icon } from "./ui/icons";
import { Login, Register, ForcePassword, ForgotPassword, ResetPassword } from "./pages/public/Auth";
import Test from "./pages/public/Test";
import Home from "./pages/public/Home";
import Methode from "./pages/public/Methode";
import Programmes from "./pages/public/Programmes";
import RepasPublic from "./pages/public/Repas";
import Apropos from "./pages/public/Apropos";
import Contact from "./pages/public/Contact";
import { MentionsLegales, Confidentialite, Conditions } from "./pages/public/Legal";

// Espaces réservés aux comptes connectés
const PRIVATE_AREAS = ["app", "cockpit", "cuisine"];

// Pages légales : accessibles à tous, connecté ou non
const LEGAL_ROUTES = {
  "/mentions-legales": MentionsLegales,
  "/confidentialite": Confidentialite,
  "/conditions": Conditions,
};
import HomeClient from "./pages/client/Home";
import Suivi, { Checkin } from "./pages/client/Suivi";
import Menus, { Repas } from "./pages/client/Menus";
import Rdv from "./pages/client/Rdv";
import Journal from "./pages/client/Journal";
import Conseils from "./pages/client/Conseils";
import Reussites from "./pages/client/Reussites";
import Programme from "./pages/client/Programme";
import Courses from "./pages/client/Courses";
import Profil, { Fiche, Factures } from "./pages/client/Profil";
import Chat from "./pages/shared/Chat";
import Visio from "./pages/shared/Visio";
import NotFound, { InnerNotFound } from "./pages/shared/NotFound";
import "./styles.css";
import "./styles/public-polish.css";

// Avant le premier rendu : évite un flash clair à l'ouverture en mode sombre
applyTheme();

// Cockpit et cuisine chargés à la demande (allège l'appli client)
const AdminApp = lazy(() => import("./pages/admin/AdminApp"));
const KitchenApp = lazy(() => import("./pages/kitchen/KitchenApp"));

function ClientMessages() {
  const cabinet = usePublicContact(); // nom et titre modifiables dans Paramètres → Cabinet
  return (
    <div className="page page-chat">
      <div className="chat-head">
        <img
          src="/annick_face.jpg"
          alt=""
          className="avatar"
          width="44"
          height="44"
        />
        <div>
          <strong>{cabinet.practitioner || cabinet.name}</strong>
          <p className="muted small">{cabinet.title} · répond sous 24 h</p>
        </div>
      </div>
      <Chat path="/me/messages" />
    </div>
  );
}

function ClientVisio() {
  const { path } = useRoute();
  const params = matchPath("/app/visio/:id", path) || {};
  return <Visio id={params.id} />;
}

const CLIENT_ROUTES = [
  ["/app", HomeClient],
  ["/app/suivi", Suivi],
  ["/app/checkin", Checkin],
  ["/app/journal", Journal],
  ["/app/reussites", Reussites],
  ["/app/programme", Programme],
  ["/app/courses", Courses],
  ["/app/conseils", Conseils],
  ["/app/conseils/:id", Conseils],
  ["/app/menus", Menus],
  ["/app/repas", Repas],
  ["/app/rdv", Rdv],
  ["/app/visio/:id", ClientVisio],
  ["/app/messages", ClientMessages],
  ["/app/profil", Profil],
  ["/app/fiche", Fiche],
  ["/app/factures", Factures],
];
// Navigation de l'espace client : [adresse, icône, libellé, libellé court (barre du bas), adresses rattachées]
// Toutes les rubriques sont visibles dans le menu latéral (ordinateur, tablette) ; la barre du bas
// (téléphone) garde les 5 plus utilisées, le reste passe par l'avatar (Profil) et l'accueil.
const NAV = [
  ["/app", "home", "Accueil", "Accueil", []],
  ["/app/suivi", "chart", "Ma progression", "Progrès", ["/app/checkin"]],
  ["/app/programme", "star", "Mon programme", null, []],
  ["/app/reussites", "bolt", "Mes réussites", null, []],
  ["/app/menus", "menu", "Repas", "Repas", ["/app/repas", "/app/journal", "/app/courses"]],
  ["/app/rdv", "calendar", "Agenda", "Agenda", ["/app/visio"]],
  ["/app/messages", "message", "Messages", "Messages", []],
  ["/app/conseils", "leaf", "Conseils", null, []],
  ["/app/factures", "invoice", "Factures", null, []],
];
// Pages qui profitent de toute la largeur (les autres restent dans une colonne confortable à lire)
const WIDE_PAGES = ["/app", "/app/suivi", "/app/reussites", "/app/rdv", "/app/programme", "/app/menus", "/app/courses"];

const initials = (u) => `${(u.first_name || "")[0] || ""}${(u.last_name || "")[0] || ""}`.toUpperCase();

function ClientShell() {
  const { path } = useRoute();
  const { user } = useAuth();
  const route = CLIENT_ROUTES.find(([p]) => matchPath(p, path));
  const Page = route ? route[1] : InnerNotFound; // adresse inconnue dans l'espace client : page 404
  const active = ([p, , , , also]) =>
    p === "/app" ? path === "/app" : path.startsWith(p) || also.some((a) => path.startsWith(a));
  const unread = useUnread("client");
  const badge = (p) =>
    p === "/app/messages" && unread ? (
      <span className="nav-badge" aria-label={`${unread} non lu${unread > 1 ? "s" : ""}`}>{unread > 9 ? "9+" : unread}</span>
    ) : null;
  const profileOn = path.startsWith("/app/profil") || path.startsWith("/app/fiche");
  return (
    <div className="client-shell">
      <aside className="client-side" aria-label="Menu de l’espace client">
        <Link to="/app" className="brand client-side-brand" aria-label="Vélona, accueil">
          <img src="/symbol.png" alt="" width="32" height="32" />
          <img src="/wordmark.png" alt="Vélona" height="22" />
        </Link>
        <nav className="client-side-nav" aria-label="Navigation">
          {NAV.map((item) => {
            const [p, icon, label] = item;
            const on = active(item);
            return (
              <Link key={p} to={p} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
                <Icon name={icon} size={20} />
                <span className="grow">{label}</span>
                {badge(p)}
              </Link>
            );
          })}
        </nav>
        <Link to="/app/profil" className={`client-side-profile${profileOn ? " on" : ""}`} aria-current={profileOn ? "page" : undefined}>
          <span className="client-avatar" aria-hidden="true">{initials(user)}</span>
          <span className="grow"><strong>{user.first_name} {user.last_name}</strong><span className="muted small">Mon profil</span></span>
        </Link>
      </aside>

      <header className="client-top">
        <Link to="/app" className="brand" aria-label="Vélona, accueil">
          <img src="/symbol.png" alt="" width="30" height="30" />
          <img src="/wordmark.png" alt="Vélona" height="22" />
        </Link>
        <Link to="/app/profil" className="client-avatar client-top-avatar" aria-label="Mon profil">{initials(user)}</Link>
      </header>

      <main className={`client-main${WIDE_PAGES.includes(path) ? " is-wide" : ""}`}>
        <Page />
      </main>

      <nav className="bottom-nav" aria-label="Navigation principale">
        {NAV.filter((item) => item[3]).map((item) => {
          const [p, icon, , short] = item;
          const on = active(item);
          return (
            <Link key={p} to={p} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>
              <Icon name={icon} size={22} />
              <span>{short}</span>
              {badge(p)}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function Root() {
  const { user } = useAuth();
  const { path } = useRoute();
  useThemeSync(path);
  // Temps réel (messagerie) pour les clients et Annick, coupé à la déconnexion
  const liveUser = user && (user.role === "client" || user.role === "admin") ? user.id : null;
  useEffect(() => {
    if (!liveUser) return undefined;
    startLive();
    return stopLive;
  }, [liveUser]);
  useEffect(() => {
    if (user === undefined) return;

    // Les pages publiques restent accessibles sans connexion.
    const publicRoutes = [
      "/",
      "/connexion",
      "/inscription",
      "/mot-de-passe-oublie",
      "/reinitialiser",
      "/test",
      "/methode",
      "/programmes",
      "/repas",
      "/a-propos",
      "/contact",
      ...Object.keys(LEGAL_ROUTES),
    ];

    const area = path.split("/")[1];

    if (!user) {
      // Espace réservé : connexion. Adresse inconnue : page 404 (pas de redirection trompeuse).
      if (!publicRoutes.includes(path) && PRIVATE_AREAS.includes(area)) {
        navigate("/connexion", { replace: true });
      }
      return;
    }

    // Un utilisateur connecté ne doit pas être redirigé
    // automatiquement depuis la page vitrine "/".
    if (path === "/") return;

    // Redirection après connexion ou inscription.
    if (path === "/connexion" || path === "/inscription" || path === "/mot-de-passe-oublie") {
      navigate(homeFor(user), { replace: true });
      return;
    }
    // Lien de réinitialisation ouvert alors qu'une session est déjà active :
    // on laisse la page s'afficher (elle remplace la session après succès).
    if (path === "/reinitialiser") return;
    // Pages légales : consultables aussi une fois connecté (liens depuis le profil)
    if (LEGAL_ROUTES[path]) return;

    // Vérification des espaces autorisés selon le rôle (une adresse inconnue affiche la page 404).
    const allowed =
      user.role === "admin"
        ? ["cockpit", "cuisine", "test"]
        : user.role === "kitchen"
        ? ["cuisine"]
        : ["app", "test"];

    if (PRIVATE_AREAS.includes(area) && !allowed.includes(area)) {
      navigate(homeFor(user), { replace: true });
    }
  }, [user, path]);
  if (user === undefined)
    return (
      <div className="boot">
        <img
          src="/symbol.png"
          alt=""
          width="64"
          height="64"
          className="boot-logo"
        />
      </div>
    );
  if (path === "/test") return <Test />;
  if (path === "/methode") return <Methode />;
  if (path === "/programmes") return <Programmes />;
  if (path === "/repas") return <RepasPublic />;
  if (path === "/a-propos") return <Apropos />;
  if (path === "/contact") return <Contact />;
  if (LEGAL_ROUTES[path]) {
    const LegalPage = LEGAL_ROUTES[path];
    return <LegalPage />;
  }
  if (path === "/reinitialiser") return <ResetPassword />;
  if (!user) {
    if (path === "/mot-de-passe-oublie") return <ForgotPassword />;
    if (path === "/inscription") return <Register />;
    if (path === "/connexion") return <Login />;
    if (path === "/") return <Home />;
    return PRIVATE_AREAS.includes(path.split("/")[1]) ? <Loading /> : <NotFound />;
  }
  if (path === "/") return <Home />;
  if (user.must_change_password) return <ForcePassword />;
  const area = path.split("/")[1];
  if (area === "cockpit" && user.role === "admin")
    return (
      <Suspense fallback={<Loading />}>
        <AdminApp />
      </Suspense>
    );
  if (area === "cuisine" && (user.role === "kitchen" || user.role === "admin"))
    return (
      <Suspense fallback={<Loading />}>
        <KitchenApp />
      </Suspense>
    );
  if (area === "app" && user.role === "client") return <ClientShell />;
  // Espace d'un autre rôle : redirection en cours. Sinon, adresse inconnue.
  return PRIVATE_AREAS.includes(area) ? <Loading /> : <NotFound />;
}

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <RouterProvider>
      <AuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <Root />
          </ConfirmProvider>
        </ToastProvider>
      </AuthProvider>
    </RouterProvider>
  );
}

if (
  "serviceWorker" in navigator &&
  (location.protocol === "https:" || location.hostname === "localhost")
) {
  window.addEventListener("load", () =>
    navigator.serviceWorker.register("/sw.js").catch(() => {})
  );
}
