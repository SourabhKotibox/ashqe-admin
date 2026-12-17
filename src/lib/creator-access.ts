type ModuleGrant = {
  canView?: boolean;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  canUpload?: boolean;
};

const NONE: ModuleGrant = { canView: false, canCreate: false, canEdit: false, canDelete: false };
const CATALOG: ModuleGrant = { canView: true, canCreate: true, canEdit: true, canDelete: true };

/**
 * Permission pack for the influencer role. Mirrors
 * `CREATOR_MODULE_PERMISSIONS` on ashqe-api-server. Approval grants this pack;
 * the console uses it so a creator sees these sections even when the login
 * payload is still missing flags.
 * Creators can edit their own rows. They cannot delete movies, series,
 * episodes, or media folders: those canDelete flags stay false, and the API
 * rejects the delete even if a stored flag is true.
 * `creatorRevenue.canView` is on so the earnings section is part of the pack.
 * canEdit stays off: creators cannot change rates.
 */
export const CREATOR_MODULE_PERMISSIONS: Record<string, ModuleGrant> = {
  users: { ...NONE },
  movies: { canView: true, canCreate: true, canEdit: true, canDelete: false },
  tvShows: { canView: true, canCreate: true, canEdit: true, canDelete: false },
  genres: { ...CATALOG },
  actors: { ...CATALOG },
  directors: { ...CATALOG },
  languages: { ...CATALOG },
  countries: { ...CATALOG },
  categories: { ...NONE },
  mediaLibrary: { canView: true, canUpload: true, canDelete: false },
  banners: { ...NONE },
  promotions: { ...NONE },
  influencers: { ...NONE },
  ads: { ...NONE },
  pages: { ...NONE },
  faqs: { ...NONE },
  subscriptions: { ...NONE },
  subscriptionPlans: { ...NONE },
  planLimits: { ...NONE },
  notifications: { ...NONE },
  notificationTemplates: { ...NONE },
  settings: { ...NONE },
  reviews: { ...NONE },
  creatorRevenue: { canView: true, canCreate: false, canEdit: false, canDelete: false },
};

/** A copy safe to send when creating or updating a creator account. */
export function cloneCreatorModulePermissions() {
  return JSON.parse(JSON.stringify(CREATOR_MODULE_PERMISSIONS)) as Record<string, ModuleGrant>;
}

/**
 * Console paths an approved creator (`role === "influencer"`) may open.
 * `section` matches `user.sections` from GET /api/auth/me.
 * Seasons and episodes share tvShows. Crew uses the directors module.
 * A null section (profile) is part of the console and is not listed in `user.sections`.
 * `earnings` is always open, even when that id is missing from `user.sections`.
 */
export const CREATOR_ROUTES: { prefix: string; module: string | null; section: string | null }[] = [
  { prefix: "/dashboard", module: null, section: "dashboard" },
  { prefix: "/earnings", module: null, section: "earnings" },
  { prefix: "/profile", module: null, section: null },
  { prefix: "/media-library", module: "mediaLibrary", section: "mediaLibrary" },
  { prefix: "/movies", module: "movies", section: "movies" },
  { prefix: "/tv-shows", module: "tvShows", section: "tvShows" },
  { prefix: "/episodes", module: "tvShows", section: "tvShows" },
  { prefix: "/seasons", module: "tvShows", section: "tvShows" },
  // Vertical (9:16) series and their episodes share the tvShows module, like the API.
  // The Shorts page manager (/vertical-series/shorts-page) stays staff-only.
  { prefix: "/vertical-series", module: "tvShows", section: "verticalSeries" },
  { prefix: "/languages", module: "languages", section: "languages" },
  { prefix: "/genres", module: "genres", section: "genres" },
  { prefix: "/actors", module: "actors", section: "actors" },
  { prefix: "/directors", module: "directors", section: "directors" },
  { prefix: "/crew", module: "directors", section: "crew" },
  { prefix: "/countries", module: "countries", section: "countries" },
];

export const CREATOR_ROUTE_PREFIXES = CREATOR_ROUTES.map((route) => route.prefix);

export const CREATOR_EARNINGS_PATH = "/earnings";
export const ADMIN_CREATOR_REVENUE_PATH = "/creator-revenue";
export const ADMIN_CREATOR_RATES_PATH = "/creator-rates";
export const ADMIN_CONTENT_ANALYTICS_PATH = "/content-analytics";

export const CREATOR_REMOVAL_NOTE = "Content can only be removed by Ashqe admins.";

/** Published and in-review titles cannot have their video replaced or cleared by a creator. */
export function creatorVideoLocked(status?: string | null) {
  return status === "published" || status === "moderation";
}

type StoredVideo = {
  status?: string | null;
  hlsUrl?: string | null;
  videoUrl?: string | null;
  sourceVideoUrl?: string | null;
  videoQualities?: Array<{ url?: string | null }> | null;
};

/** Put the stored video back on a save so a locked title cannot be cleared or replaced. */
export function keepStoredCreatorVideo<T extends Record<string, any>>(payload: T, existing?: StoredVideo | null): T {
  if (!existing) return payload;
  const next: Record<string, any> = { ...payload };
  if (existing.hlsUrl) next.hlsUrl = existing.hlsUrl;
  if (existing.videoUrl) next.videoUrl = existing.videoUrl;
  if (existing.sourceVideoUrl) next.sourceVideoUrl = existing.sourceVideoUrl;
  if (Array.isArray(existing.videoQualities) && existing.videoQualities.length) {
    next.videoQualities = existing.videoQualities;
  }
  return next as T;
}

/**
 * Client-side mirror of the API creator video lock.
 * `statusOverride` is the parent series status for an episode.
 */
export function creatorVideoSaveError(
  isCreator: boolean,
  existing: StoredVideo | null | undefined,
  next: { hlsUrl?: string | null; videoQualities?: Array<{ url?: string | null }> | null },
  statusOverride?: string | null,
) {
  if (!isCreator || !existing) return null;
  const previousVideo = [existing.hlsUrl, existing.videoUrl, existing.sourceVideoUrl]
    .map((value) => String(value || "").trim())
    .find(Boolean) || "";
  const nextVideo = String(next.hlsUrl || "").trim();
  const previousQualities = (existing.videoQualities || []).map((row) => String(row?.url || "").trim()).filter(Boolean).sort();
  const nextQualities = (next.videoQualities || []).map((row) => String(row?.url || "").trim()).filter(Boolean).sort();
  if (previousVideo && !nextVideo) return "Creators cannot remove the video from their content.";
  if (previousQualities.length > 0 && nextQualities.length === 0) return "Creators cannot remove the video from their content.";
  const locked = creatorVideoLocked(statusOverride ?? existing.status);
  if (!locked) return null;
  if (previousVideo && nextVideo && previousVideo !== nextVideo) {
    return "Creators cannot replace the video on content that is published or in review.";
  }
  if (previousQualities.length > 0 && previousQualities.join("|") !== nextQualities.join("|")) {
    return "Creators cannot replace the video on content that is published or in review.";
  }
  return null;
}

type DeletePermissionUser = {
  role?: string;
  modulePermissions?: {
    movies?: { canDelete?: boolean };
    tvShows?: { canDelete?: boolean };
  } | null;
} | null | undefined;

/**
 * Movie, series, and episode deletes are admin or superadmin only.
 * A superadmin bypasses the module flag. An admin still needs canDelete
 * when that flag is present. Influencers and other staff stay blocked.
 */
export function canAdminDeleteTitle(user: DeletePermissionUser, type: "movie" | "series") {
  if (!user || user.role === "influencer") return false;
  if (user.role === "superadmin") return true;
  if (user.role !== "admin") return false;
  const grant = type === "series" ? user.modulePermissions?.tvShows : user.modulePermissions?.movies;
  if (!grant || grant.canDelete == null) return true;
  return Boolean(grant.canDelete);
}

type RevenuePermissionUser = {
  role?: string;
  modulePermissions?: {
    creatorRevenue?: { canView?: boolean; canEdit?: boolean };
    influencers?: { canView?: boolean };
  } | null;
} | null | undefined;

export function canViewCreatorRevenueAdmin(user: RevenuePermissionUser) {
  if (!user || user.role === "influencer") return false;
  if (user.role === "superadmin" || user.role === "admin") return true;
  const perms = user.modulePermissions?.creatorRevenue;
  return Boolean(perms?.canView || perms?.canEdit);
}

export function canEditCreatorRevenue(user: RevenuePermissionUser) {
  if (!user || user.role === "influencer") return false;
  if (user.role === "superadmin") return true;
  return Boolean(user.modulePermissions?.creatorRevenue?.canEdit);
}

/** Hourly rate edits on the new rates API. Admins and superadmins only. Creators stay read-only. */
export function canEditCreatorHourlyRate(user: { role?: string } | null | undefined) {
  return user?.role === "admin" || user?.role === "superadmin";
}

/** Staff creator profile. Matches GET /api/admin/creators/:id/profile (admin, superadmin, or influencers.canView). */
export function canViewCreatorProfile(user: RevenuePermissionUser) {
  if (!user || user.role === "influencer") return false;
  if (user.role === "superadmin" || user.role === "admin") return true;
  return Boolean(user.modulePermissions?.influencers?.canView);
}

export function isInfluencerRole(user: { role?: string } | null | undefined) {
  return user?.role === "influencer";
}

/**
 * Catalog modules an influencer account is granted.
 * Crew people use `directors` (there is no `crews` key).
 * Country writes use `countries` for creators. Staff country writes still use `settings`.
 */
export const CATALOG_MODULE_KEYS = {
  language: "languages",
  genre: "genres",
  actor: "actors",
  director: "directors",
  crew: "directors",
  country: "countries",
} as const;

export type CatalogPermissionKind = keyof typeof CATALOG_MODULE_KEYS;
export type CatalogPermissionAction = "canView" | "canCreate" | "canEdit" | "canDelete";

type PermissionUser = {
  role?: string;
  id?: string;
  _id?: string;
  modulePermissions?: Record<string, Partial<Record<CatalogPermissionAction, boolean>> | undefined>;
} | null | undefined;

export function catalogModuleKey(kind: CatalogPermissionKind) {
  return CATALOG_MODULE_KEYS[kind];
}

const CREATOR_BLOCKED_PREFIXES = ["/vertical-series/shorts-page"];

function matchCreatorRoute(path: string) {
  if (CREATOR_BLOCKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(prefix + "/"))) {
    return undefined;
  }
  return CREATOR_ROUTES
    .filter((route) => path === route.prefix || path.startsWith(`${route.prefix}/`))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
}

/** Pack module for a creator console path. Undefined means the path is outside the creator console. */
export function creatorModuleForPath(path: string): string | null | undefined {
  const match = matchCreatorRoute(path);
  if (!match) return undefined;
  return match.module;
}

function packAllows(moduleName: string | null | undefined, ...actions: string[]) {
  if (moduleName == null) return true;
  const grant = CREATOR_MODULE_PERMISSIONS[moduleName];
  if (!grant) return false;
  const needed = actions.length > 0 ? actions : ["canView", "canUpload"];
  return needed.some((action) => Boolean(grant[action as keyof ModuleGrant]));
}

/**
 * Influencers open a creator path when `user.sections` includes it.
 * When that list is missing, the role pack is the fallback.
 * Revenue (`earnings`) is always included. Paths outside the creator console stay closed.
 */
export function influencerMayOpenPath(path: string, sections?: readonly string[] | null) {
  const match = matchCreatorRoute(path);
  if (!match) return false;
  // Sections issued before vertical series joined the creator pack have no
  // "verticalSeries" entry; those creators still get it through the tvShows section.
  if (match.section === "verticalSeries") {
    if (!Array.isArray(sections)) return packAllows(match.module, "canView", "canUpload");
    return sections.includes("verticalSeries") || sections.includes("tvShows");
  }
  if (match.section === "earnings") return true;
  if (Array.isArray(sections)) {
    if (match.section == null) return true;
    return sections.includes(match.section);
  }
  return packAllows(match.module, "canView", "canUpload");
}

/**
 * Influencers are checked against the catalog key above.
 * Other roles keep the existing form behavior; the API still enforces their module flags.
 */
export function hasCatalogPermission(user: PermissionUser, kind: CatalogPermissionKind, action: CatalogPermissionAction) {
  if (!user) return false;
  if (user.role === "superadmin") return true;
  if (!isInfluencerRole(user)) return true;
  const moduleName = CATALOG_MODULE_KEYS[kind];
  const fromPack = Boolean(CREATOR_MODULE_PERMISSIONS[moduleName]?.[action]);
  const fromPayload = Boolean(user.modulePermissions?.[moduleName]?.[action]);
  return fromPack || fromPayload;
}

/** Creators may edit or delete a catalog row only when `createdBy` is their own id. */
export function canMutateOwnedCatalogRow(
  user: PermissionUser,
  kind: CatalogPermissionKind,
  createdBy: unknown,
  action: "canEdit" | "canDelete"
) {
  if (!hasCatalogPermission(user, kind, action)) return false;
  if (!isInfluencerRole(user)) return true;
  const owner = createdBy && typeof createdBy === "object"
    ? ((createdBy as { _id?: unknown; id?: unknown })._id || (createdBy as { id?: unknown }).id)
    : createdBy;
  const self = user?.id || user?._id;
  return Boolean(self) && String(owner || "") === String(self);
}

const CREATOR_EDITORIAL_KEYS = ["status", "featured", "trending", "isFeatured", "isTrending"] as const;

/**
 * Creators must not send publish or editorial flags. The API rejects
 * `status: "published"` and any featured/trending value that is on, including
 * when an editor already set those flags and the creator is only saving edits.
 */
export function omitCreatorEditorialFields<T extends Record<string, any>>(payload: T, isCreator: boolean): T {
  if (!isCreator) return payload;
  const next = { ...payload };
  for (const key of CREATOR_EDITORIAL_KEYS) delete next[key];
  return next;
}

export function isCreatorConsolePath(path: string) {
  return CREATOR_ROUTE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export const MUST_CHANGE_PASSWORD_KEY = "mustChangePassword";

export function readMustChangePasswordFlag() {
  try {
    return sessionStorage.getItem(MUST_CHANGE_PASSWORD_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeMustChangePasswordFlag(value: boolean) {
  try {
    if (value) sessionStorage.setItem(MUST_CHANGE_PASSWORD_KEY, "1");
    else sessionStorage.removeItem(MUST_CHANGE_PASSWORD_KEY);
  } catch {
    /* ignore private-mode storage failures */
  }
}

/** Login and profile payloads both may carry the first-login flag. */
export function mustChangePasswordFromAuthPayload(data: any): boolean {
  return Boolean(data?.mustChangePassword ?? data?.user?.mustChangePassword ?? data?.adminUser?.mustChangePassword);
}
