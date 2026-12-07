
import { Switch, Route, Router as WouterRouter, useLocation, useParams, Redirect } from "wouter";
import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { UploadQueueProvider } from "@/contexts/UploadQueueContext";
import { MiniPlayerProvider } from "@/contexts/MiniPlayerContext";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "next-themes";
import { useEffect, useState } from "react";

import { Layout } from "@/components/layout";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { SettingsProvider, useSettings } from "@/contexts/SettingsContext";
import { useGetMe } from "@/lib/api-client";
import { useToast } from "@/hooks/use-toast";

// Helper to convert hex to HSL
function hexToHSL(hex: string): { h: number; s: number; l: number } {
  let r = parseInt(hex.slice(1, 3), 16) / 255;
  let g = parseInt(hex.slice(3, 5), 16) / 255;
  let b = parseInt(hex.slice(5, 7), 16) / 255;

  let max = Math.max(r, g, b);
  let min = Math.min(r, g, b);
  let h = 0, s, l = (max + min) / 2;

  if (max === min) {
    h = s = 0; // achromatic
  } else {
    let d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
    h = Math.round(h * 60);
  }
  s = Math.round(s * 100);
  l = Math.round(l * 100);
  return { h, s, l };
}

// Color themes data
const COLOR_THEMES = [
  { id: "orange", a: "#FF8C38", b: "#F97316" },
  { id: "blue-green", a: "#3b82f6", b: "#10b981" },
  { id: "orange-yellow", a: "#FF8C38", b: "#F97316" },
  { id: "pink-purple", a: "#ec4899", b: "#a855f7" },
  { id: "purple-orange", a: "#8b5cf6", b: "#FF8C38" },
  { id: "green-pink", a: "#22c55e", b: "#ec4899" },
];

// Component to apply custom theme
function ThemeApplier() {
  const { settings } = useSettings();
  const [location] = useLocation();
  
  useEffect(() => {
    const root = document.documentElement;
    
    // Find selected color theme
    const theme = COLOR_THEMES.find(t => t.id === settings.colorTheme);
    let primaryColor = settings.primaryColor;
    
    if (theme && !settings.primaryColor) {
      primaryColor = theme.a;
    }
    
    // Convert primary color to HSL
    const hsl = hexToHSL(primaryColor || "#FF8C38");
    root.style.setProperty("--primary", `${hsl.h} ${hsl.s}% ${hsl.l}%`);
    root.style.setProperty("--sidebar-primary", `${hsl.h} ${hsl.s}% ${hsl.l}%`);
    root.style.setProperty("--destructive", `${hsl.h} ${hsl.s}% ${hsl.l}%`);
    root.style.setProperty("--ring", `${hsl.h} ${hsl.s}% ${hsl.l}%`);
    root.style.setProperty("--chart-1", `${hsl.h} ${hsl.s}% ${hsl.l}%`);
  }, [settings.colorTheme, settings.primaryColor]);

  useEffect(() => {
    const name = settings.platformName || "Ashqe";
    
    // Convert path to a readable page name
    const pathSegments = location.split('/').filter(Boolean);
    let pageName = "Home";
    
    if (pathSegments.length > 0) {
      const firstSegment = pathSegments[0];
      // Convert e.g., "user-profile" to "User Profile"
      pageName = firstSegment
        .split('-')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
    }
    
    // Identify frontend routes
    const frontendPrefixes = [
      "/membership", "/account", "/wishlist", 
      "/help-support", "/browse", "/partner-program", "/creator-program",
      "/movie", "/watch", "/page", "/login", "/register",
      "/tv-shows-browse", "/show"
    ];
    
    const isFrontend = location === "/" || location === "" || frontendPrefixes.some(p => location.startsWith(p));
    const suffix = isFrontend ? name : `${name} Admin`;
    
    // Check if it's the root
    if (location === "/" || location === "") {
      document.title = `Home | ${name}`;
    } else {
      document.title = `${pageName} | ${suffix}`;
    }
  }, [settings.platformName, location]);

  return null;
}

import NotFound from "@/pages/not-found";
import Login from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import UsersList from "@/pages/users-list";
import UserDetail from "@/pages/user-detail";
import LanguagesList from "@/pages/languages-list";
import PromotionsList from "@/pages/promotions-list";
import PromotionForm from "@/pages/promotion-form";
import BannersPage from "@/pages/banners";
import BannerForm from "@/pages/banner-form";
import PagesPage from "@/pages/pages";
import PageForm from "@/pages/page-form";
import AdsPage from "@/pages/ads";
import AdForm from "@/pages/ad-form";
import Settings from "@/pages/settings";
import Branding from "@/pages/branding";
import IconsPage from "@/pages/icons";
import MediaLibraryPage from "@/pages/media-library";
import GenresPage from "@/pages/genres";
import GenreFormPage from "@/pages/genre-form";
import PlansPage from "@/pages/plans";
import PlanFormPage from "@/pages/plan-form";
import SubscriptionsListPage from "@/pages/subscriptions-list";
import SubscriptionFormPage from "@/pages/subscription-form";
import PlanLimitsPage from "@/pages/plan-limits";
import PlanLimitFormPage from "@/pages/plan-limit-form";
import FaqListPage from "@/pages/faq-list";
import FaqFormPage from "@/pages/faq-form";
import ActorsListPage from "@/pages/actors-list";
import ActorFormPage from "@/pages/actor-form";
import DirectorsListPage from "@/pages/directors-list";
import DirectorFormPage from "@/pages/director-form";
import CrewListPage from "@/pages/crew-list";
import CrewFormPage from "@/pages/crew-form";
import CountriesListPage from "@/pages/countries-list";
import CountryFormPage from "@/pages/country-form";
import NotificationListPage from "@/pages/notification-list";
import NotificationTemplatesPage from "@/pages/notification-templates";
import NotificationTemplateFormPage from "@/pages/notification-template-form";
import ProfilePage from "@/pages/profile";
import AppManagement from "@/pages/app-management";
import HomeSections from "@/pages/home-sections";
import WebHomeSections from "@/pages/web-home-sections";
import MoviesPage from "@/pages/movies";
import MovieForm from "@/pages/movie-form";
import StreamingHomePage from "@/pages/streaming-home";
import MovieDetailPage from "@/pages/movie-detail";
import WatchPage from "@/pages/watch";
import CategoriesBrowsePage from "@/pages/categories-browse";
import PublicAuthPage from "@/pages/public-auth";
import UserProfilePage from "@/pages/user-profile";
import MembershipPage from "@/pages/membership";
import PartnerProgramPage from "@/pages/partner-program";
import CreatorProgramPage from "@/pages/creator-program";
import CreatorApplicationsPage from "@/pages/creator-applications";
import { ADMIN_CONTENT_ANALYTICS_PATH, ADMIN_CREATOR_RATES_PATH, ADMIN_CREATOR_REVENUE_PATH, CREATOR_EARNINGS_PATH, canViewCreatorProfile, canViewCreatorRevenueAdmin, influencerMayOpenPath, isInfluencerRole } from "@/lib/creator-access";
import AdminPartnersPage from "@/pages/admin-partners";
import AdminPartnerDetailPage from "@/pages/admin-partner-detail";
import { captureReferralFromUrl } from "@/lib/partner-api";
import PublicPagePage from "@/pages/public-page";
import WishlistPage from "@/pages/wishlist";
import HelpSupportPage from "@/pages/help-support";
import InfluencersPage from "@/pages/influencers";
import ApprovalsPage from "@/pages/approvals";
import GoogleAdsPage from "@/pages/google-ads";
import NewHotManagement from "@/pages/new-hot-management";
import Reviews from "@/pages/reviews";
import RevenueAnalyticsPage from "@/pages/revenue-analytics";
import CreatorEarningsPage from "@/pages/creator-earnings";
import AdminCreatorRevenuePage from "@/pages/admin-creator-revenue";
import CreatorRatesPage from "@/pages/creator-rates";
import AdminContentAnalyticsPage from "@/pages/admin-content-analytics";
import StaffCreatorProfilePage from "@/pages/creator-profile";
import TvShowsPage from "@/pages/tv-shows";
import VerticalSeriesPage from "@/pages/vertical-series";
import VerticalShortsPage from "@/pages/vertical-shorts";
import TvShowForm from "@/pages/tv-show-form";
import TVShowDetailPage from "@/pages/tv-show-detail";
import EpisodesPage from "@/pages/episodes";
import EpisodeForm from "@/pages/episode-form";
import SeasonsPage from "@/pages/seasons";
import SeasonForm from "@/pages/season-form";

import TvShowsPublicPage from "@/pages/tv-shows-public";
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// Route to permission map
const routePermissions: Record<string, string | null> = {
  "/dashboard": null,
  "/media-library": "mediaLibrary",
  "/app-management": null,
  "/home-sections": "categories",
  "/influencers": "influencers",
  "/creator-applications": "influencers",
  "/approvals": "movies",
  "/users": "subscriptions",
  "/languages": "languages",
  "/genres": "genres",
  "/movies": "movies",
  "/tv-shows": "tvShows",
  "/vertical-series": "tvShows",
  "/episodes": "tvShows",
  "/seasons": "tvShows",
  "/categories": "categories",
  "/ads": "ads",
  "/google-ads": "ads",
  "/pages": "pages",
  "/promotions": "promotions",
  "/banners": "banners",
  "/reviews": "reviews",
  "/faq": "faqs",
  "/actors": "actors",
  "/directors": "directors",
  "/crew": "actors",
  "/countries": "languages",
  "/subscriptions": "subscriptions",
  "/partners": "subscriptions",
  "/plans": "subscriptionPlans",
  "/plan-limits": "planLimits",
  "/notifications": "notifications",
  "/notification-templates": "notificationTemplates",
  "/settings": "settings",
  "/settings/branding": "settings",
  "/settings/icons": "settings",
  "/profile": null,
  "/revenue-analytics": "subscriptionPlans",
  [CREATOR_EARNINGS_PATH]: null,
  [ADMIN_CREATOR_REVENUE_PATH]: "creatorRevenue",
  [ADMIN_CREATOR_RATES_PATH]: "creatorRevenue",
  [ADMIN_CONTENT_ANALYTICS_PATH]: "creatorRevenue",
};

const hasPermissionForRoute = (path: string, user: any): boolean => {
  if (path === CREATOR_EARNINGS_PATH || path.startsWith(`${CREATOR_EARNINGS_PATH}/`)) {
    return isInfluencerRole(user);
  }
  if (path === ADMIN_CREATOR_REVENUE_PATH || path.startsWith(`${ADMIN_CREATOR_REVENUE_PATH}/`)) {
    return canViewCreatorRevenueAdmin(user);
  }
  if (path === ADMIN_CREATOR_RATES_PATH || path.startsWith(`${ADMIN_CREATOR_RATES_PATH}/`)) {
    return canViewCreatorRevenueAdmin(user);
  }
  if (path === ADMIN_CONTENT_ANALYTICS_PATH || path.startsWith(`${ADMIN_CONTENT_ANALYTICS_PATH}/`)) {
    return canViewCreatorRevenueAdmin(user);
  }
  if (path === "/creators" || path.startsWith("/creators/")) {
    return canViewCreatorProfile(user);
  }
  if (user?.role === "superadmin") return true;
  if (isInfluencerRole(user)) {
    const sections = Array.isArray(user?.sections) ? user.sections : undefined;
    return influencerMayOpenPath(path, sections);
  }
  
  // Find matching route (check exact first, then prefixes)
  let permission: string | null = null;
  for (const [route, perm] of Object.entries(routePermissions)) {
    if (path === route || path.startsWith(route + "/")) {
      permission = perm;
      break;
    }
  }
  
  if (permission === null) return true;
  
  const modulePerms = user?.modulePermissions?.[permission as keyof typeof user.modulePermissions];
  if (!modulePerms) return false;
  
  return (modulePerms as any).canView || (modulePerms as any).canUpload;
};

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const [location, setLocation] = useLocation();
  const token = localStorage.getItem("adminAccessToken");
  const { data: user, isLoading, error } = useGetMe();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!token) {
      setLocation("/admin/login");
    } else if (!isLoading && error) {
      localStorage.removeItem("adminAccessToken");
      localStorage.removeItem("adminRefreshToken");
      queryClient.clear();
      setLocation("/admin/login");
    } else if (!isLoading && user === null) {
      localStorage.removeItem("adminAccessToken");
      localStorage.removeItem("adminRefreshToken");
      queryClient.clear();
      setLocation("/admin/login");
    }
  }, [token, isLoading, error, user, setLocation, queryClient]);

  if (!token) return null;
  
  if (isLoading) return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  
  if (error) {
    console.error("Error fetching user:", error);
    // While redirecting, show nothing or a subtle message instead of an error block
    return <div className="min-h-screen flex items-center justify-center">Session expired. Redirecting...</div>;
  }

  if (user === null) {
    return <div className="min-h-screen flex items-center justify-center">Session expired. Redirecting...</div>;
  }
  
  // Check permission
  const currentPath = location;
  if (!hasPermissionForRoute(currentPath, user)) {
    return <div className="min-h-screen flex items-center justify-center">Access Denied</div>;
  }

  return <>{children}</>;
}


function AdminRoutes() {
  return (
    <Layout>
      <ProtectedRoute>
      <Switch>
        <Route path="/dashboard" component={Dashboard} />
              <Route path="/users" component={UsersList} />
              <Route path="/users/:id" component={UserDetail} />
              <Route path="/languages" component={LanguagesList} />
              <Route path="/promotions/new" component={PromotionForm} />
              <Route path="/promotions/:id" component={PromotionForm} />
              <Route path="/promotions" component={PromotionsList} />
              <Route path="/banners/new" component={BannerForm} />
              <Route path="/banners/:id" component={BannerForm} />
              <Route path="/banners" component={BannersPage} />
              <Route path="/movies/new" component={MovieForm} />
              <Route path="/movies/:id/edit" component={MovieForm} />
              <Route path="/movies" component={MoviesPage} />
              <Route path="/vertical-series/shorts-page" component={VerticalShortsPage} />
              <Route path="/vertical-series/episodes/new" component={EpisodeForm} />
              <Route path="/vertical-series/episodes/:id/edit" component={EpisodeForm} />
              <Route path="/vertical-series/episodes" component={EpisodesPage} />
              <Route path="/vertical-series/new" component={TvShowForm} />
              <Route path="/vertical-series/:id/edit" component={TvShowForm} />
              <Route path="/vertical-series" component={VerticalSeriesPage} />
              <Route path="/tv-shows/new" component={TvShowForm} />
              <Route path="/tv-shows/:id/edit" component={TvShowForm} />
              <Route path="/tv-shows" component={TvShowsPage} />
              <Route path="/episodes/new" component={EpisodeForm} />
              <Route path="/episodes/:id/edit" component={EpisodeForm} />
              <Route path="/episodes" component={EpisodesPage} />
              <Route path="/seasons/new" component={SeasonForm} />

              <Route path="/seasons" component={SeasonsPage} />
              <Route path="/ads/:id" component={AdForm} />
              <Route path="/ads" component={AdsPage} />
              <Route path="/google-ads" component={GoogleAdsPage} />
              <Route path="/pages/:id" component={PageForm} />
              <Route path="/pages" component={PagesPage} />
              <Route path="/media-library" component={MediaLibraryPage} />
              <Route path="/genres/new" component={GenreFormPage} />
              <Route path="/genres/:id/edit" component={GenreFormPage} />
              <Route path="/genres" component={GenresPage} />
              <Route path="/plans/new" component={PlanFormPage} />
              <Route path="/plans/:id/edit" component={PlanFormPage} />
              <Route path="/plans" component={PlansPage} />
              <Route path="/subscriptions/new" component={SubscriptionFormPage} />
              <Route path="/subscriptions/:id/edit" component={SubscriptionFormPage} />
              <Route path="/subscriptions" component={SubscriptionsListPage} />
              <Route path="/partners/:id" component={AdminPartnerDetailPage} />
              <Route path="/partners" component={AdminPartnersPage} />
              <Route path="/plan-limits/new" component={PlanLimitFormPage} />
              <Route path="/plan-limits/:id/edit" component={PlanLimitFormPage} />
              <Route path="/plan-limits" component={PlanLimitsPage} />
              <Route path="/faq/new" component={FaqFormPage} />
              <Route path="/faq/:id/edit" component={FaqFormPage} />
              <Route path="/faq" component={FaqListPage} />
              <Route path="/actors/new" component={ActorFormPage} />
              <Route path="/actors/:id/edit" component={ActorFormPage} />
              <Route path="/actors" component={ActorsListPage} />
              <Route path="/directors/new" component={DirectorFormPage} />
              <Route path="/directors/:id/edit" component={DirectorFormPage} />
              <Route path="/directors" component={DirectorsListPage} />
              <Route path="/crew/new" component={CrewFormPage} />
              <Route path="/crew/:id/edit" component={CrewFormPage} />
              <Route path="/crew" component={CrewListPage} />
              <Route path="/countries/new" component={CountryFormPage} />
              <Route path="/countries/:id/edit" component={CountryFormPage} />
              <Route path="/countries" component={CountriesListPage} />
              <Route path="/profile" component={ProfilePage} />
              <Route path="/notifications" component={NotificationListPage} />
              <Route path="/notification-templates/:id/edit" component={NotificationTemplateFormPage} />
              <Route path="/notification-templates" component={NotificationTemplatesPage} />
              <Route path="/settings/icons" component={IconsPage} />
              <Route path="/settings/branding" component={Branding} />
              <Route path="/settings" component={Settings} />
              <Route path="/app-management" component={AppManagement} />
              <Route path="/home-sections" component={HomeSections} />
              <Route path="/web-home-sections" component={WebHomeSections} />
              <Route path="/reviews" component={Reviews} />
              <Route path="/new-hot" component={NewHotManagement} />
              <Route path="/influencers" component={InfluencersPage} />
              <Route path="/creator-applications" component={CreatorApplicationsPage} />
              <Route path="/approvals" component={ApprovalsPage} />
              <Route path="/revenue-analytics" component={RevenueAnalyticsPage} />
              <Route path="/earnings" component={CreatorEarningsPage} />
              <Route path="/creator-revenue" component={AdminCreatorRevenuePage} />
              <Route path="/creator-rates" component={CreatorRatesPage} />
              <Route path="/content-analytics" component={AdminContentAnalyticsPage} />
              <Route path="/creators/:id" component={StaffCreatorProfilePage} />
        <Route component={NotFound} />
      </Switch>
    </ProtectedRoute>
    </Layout>
  );
}

function isPublicFrontendPath(path: string) {
  if (path === "/" || path === "") return true;
  const prefixes = [
    "/login", "/register", "/movie", "/watch", "/browse",
    "/tv-shows-browse", "/show", "/account", "/wishlist",
    "/help-support", "/page", "/membership", "/drama", "/partner-program", "/creator-program",
  ];
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`));
}

/** Old Watch Now URLs like /show/:id/episode/0 must open the player, not admin. */
function ShowEpisodeRedirect() {
  const params = useParams<{ id: string; epNum?: string }>();
  const epNum = params.epNum && params.epNum !== "0" ? params.epNum : "1";
  return <Redirect to={`/watch/${params.id}/${epNum}`} />;
}

function PublicOrAdminFallback() {
  const [location] = useLocation();
  if (isPublicFrontendPath(location)) return <NotFound />;
  return <AdminRoutes />;
}

/** Partner program: remember ?ref=CODE and attach it once the visitor is signed in. */
function useReferralCapture() {
  const [location] = useLocation();
  const { toast } = useToast();

  useEffect(() => {
    try {
      const code = new URLSearchParams(window.location.search).get("ref");
      if (code && /^[A-Za-z0-9]{3,20}$/.test(code)) {
        captureReferralFromUrl();
        toast({
          title: "Partner Referral Detected",
          description: `Code ${code.toUpperCase()} has been saved and will be applied when you subscribe.`,
        });
      }
    } catch {}
  }, [location]);
}

function Router() {
  const token = localStorage.getItem("adminAccessToken");
  const [location, setLocation] = useLocation();
  useReferralCapture();

  useEffect(() => {
    if (token && location === "/admin/login") {
      setLocation("/dashboard");
    }
  }, [token, location, setLocation]);

  return (
    <Switch>
      {/* Admin routes */}
      <Route path="/admin/login" component={Login} />

      {/* Public streaming routes */}
      <Route path="/" component={StreamingHomePage} />
      <Route path="/login" component={PublicAuthPage} />
      <Route path="/register" component={PublicAuthPage} />
      <Route path="/movie/:id" component={MovieDetailPage} />
      <Route path="/watch/:id/:epNum" component={WatchPage} />
      <Route path="/watch/:id" component={WatchPage} />
      <Route path="/browse/:tab" component={CategoriesBrowsePage} />
      <Route path="/browse" component={CategoriesBrowsePage} />
      <Route path="/tv-shows-browse" component={TvShowsPublicPage} />
      <Route path="/show/:id/episode/:epNum" component={ShowEpisodeRedirect} />
      <Route path="/webseries/:id/episode/:epNum" component={ShowEpisodeRedirect} />
      <Route path="/show/:id" component={TVShowDetailPage} />
      <Route path="/webseries/:id" component={TVShowDetailPage} />
      <Route path="/account" component={UserProfilePage} />
      <Route path="/wishlist" component={WishlistPage} />
      <Route path="/help-support" component={HelpSupportPage} />
      <Route path="/page/:slug" component={PublicPagePage} />
      <Route path="/membership" component={MembershipPage} />
      <Route path="/partner-program" component={PartnerProgramPage} />
      <Route path="/creator-program" component={CreatorProgramPage} />
      
      {/* Admin catch-all route (must be at the end) */}
      <Route>
        <PublicOrAdminFallback />
      </Route>
    </Switch>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
      <LanguageProvider>
        <SettingsProvider>
          <ThemeApplier />
          <QueryClientProvider client={queryClient}>
            <UploadQueueProvider>
              <TooltipProvider>
                <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
                  <MiniPlayerProvider>
                    <Router />
                    <Toaster />
                  </MiniPlayerProvider>
                </WouterRouter>
              </TooltipProvider>
            </UploadQueueProvider>
          </QueryClientProvider>
        </SettingsProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;
