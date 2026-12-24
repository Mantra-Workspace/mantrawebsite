/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck — dev-only mock client with untyped rows.
import { DEFAULT_AGREEMENT, TICKS } from "./agreements";
import { getRequest } from "@tanstack/react-start/server";
import {
  LOCAL_ADMIN_EMAIL,
  LOCAL_ADMIN_ID,
  LOCAL_ADMIN_NAME,
  LOCAL_HOSTS,
  LOCAL_WORKSPACE_ID,
} from "./local-dev";

// Local development only: a seeded, in-memory stand-in for Supabase.
// It is used when the app runs under Vite dev on localhost and the browser has the
// dev session cookie. A production build (NODE_ENV=production) never uses it.

type Row = Record<string, any>;
type Db = Record<string, Row[]>;

const DEV = process.env.NODE_ENV === "development";

const HOST_RE = new RegExp(
  `^(?:${LOCAL_HOSTS.map((h) => h.replace(/[[\]]/g, "\\$&")).join("|")})(?::\\d+)?$`,
  "i",
);

export function isLocalDevMode() {
  return DEV;
}

/** Is this request from a local dev host (localhost / 127.0.0.1)? */
export function isLocalDevRequest() {
  if (!DEV) return false;
  try {
    const req = getRequest();
    const url = new URL(req.url);
    const host = req.headers.get("host") ?? url.host;
    return HOST_RE.test(host);
  } catch {
    return false;
  }
}

/** Cheap sync check for the dev session cookie (the real server still verifies it). */
export function hasLocalSessionCookie() {
  if (!isLocalDevRequest()) return false;
  try {
    const header = getRequest().headers.get("cookie") ?? "";
    const m = header.match(/(?:^|;\s*)mantra_session=([^;]+)/);
    if (!m) return false;
    const raw = decodeURIComponent(m[1]!);
    const body = raw.split(".")[0] ?? "";
    const json = atob(body.replace(/-/g, "+").replace(/_/g, "/"));
    return json.includes(LOCAL_ADMIN_ID);
  } catch {
    return false;
  }
}

export function localAdminUser() {
  return {
    id: LOCAL_ADMIN_ID,
    email: LOCAL_ADMIN_EMAIL,
    user_metadata: {
      full_name: LOCAL_ADMIN_NAME,
      name: LOCAL_ADMIN_NAME,
      discord_id: "900000000000000001",
      discord_name: "localadmin",
      roblox_id: "9001",
      roblox_username: "LocalAdmin",
      terms_accepted_at: iso(-60 * 24 * 30),
    },
    identities: [
      {
        provider: "discord",
        id: "900000000000000001",
        identity_data: { preferred_username: "localadmin", full_name: LOCAL_ADMIN_NAME },
      },
      {
        provider: "roblox",
        id: "9001",
        identity_data: { preferred_username: "LocalAdmin", full_name: "LocalAdmin" },
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------
const W = LOCAL_WORKSPACE_ID;
const U = LOCAL_ADMIN_ID;
const M1 = "33333333-3333-4333-8333-333333333331";
const M2 = "33333333-3333-4333-8333-333333333332";
const M3 = "33333333-3333-4333-8333-333333333333";
const M4 = "33333333-3333-4333-8333-333333333334";
const MOD_USER = "44444444-4444-4444-8444-444444444441";

const iso = (offsetMinutes: number) => new Date(Date.now() + offsetMinutes * 60000).toISOString();
const day = (offsetDays: number) =>
  new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
const tinyPng =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#e2eee4"/><text x="160" y="96" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#2f6b45">Sample evidence</text></svg>',
  );

const SESSION_TYPES = [
  {
    name: "Training",
    color: "blue",
    slots: [
      { name: "Co-host", count: 1 },
      { name: "Helper", count: 2 },
    ],
  },
  {
    name: "Shift",
    color: "green",
    slots: [
      { name: "Co-host", count: 1 },
      { name: "Helper", count: 3 },
    ],
  },
  { name: "Interview", color: "violet", slots: [{ name: "Interviewer", count: 1 }] },
  { name: "Meeting", color: "amber", slots: [] },
  { name: "Event", color: "red", slots: [{ name: "Helper", count: 4 }] },
];

const DISCORD_ROLES = [
  { id: "123456789012345680", name: "Verified", color: 0x2f9a4a, position: 3 },
  { id: "123456789012345681", name: "Staff", color: 0x2f7fe0, position: 2 },
  { id: "123456789012345682", name: "Management", color: 0xc27a12, position: 1 },
];
const DISCORD_CHANNELS = [
  { id: "123456789012345683", name: "general" },
  { id: "123456789012345684", name: "staff-chat" },
  { id: "123456789012345685", name: "reports" },
  { id: "123456789012345686", name: "logs" },
];

function seed(): Db {
  const users = [
    {
      id: U,
      email: LOCAL_ADMIN_EMAIL,
      created_at: iso(-60 * 24 * 30),
      last_sign_in_at: iso(-5),
      user_metadata: localAdminUser().user_metadata,
    },
    {
      id: M1,
      email: "alex@mantra.local",
      created_at: iso(-55 * 24 * 30),
      last_sign_in_at: iso(-30),
      user_metadata: {
        full_name: "Alex Rivera",
        discord_id: "900000000000000011",
        discord_name: "alexr",
        roblox_id: "1001",
        roblox_username: "AlexRivera",
      },
    },
    {
      id: M2,
      email: "sam@mantra.local",
      created_at: iso(-50 * 24 * 30),
      last_sign_in_at: iso(-60),
      user_metadata: {
        full_name: "Sam Carter",
        discord_id: "900000000000000012",
        discord_name: "samc",
        roblox_id: "1002",
        roblox_username: "SamCarter",
      },
    },
    {
      id: M3,
      email: "jordan@mantra.local",
      created_at: iso(-40 * 24 * 30),
      last_sign_in_at: iso(-120),
      user_metadata: {
        full_name: "Jordan Lee",
        discord_id: "900000000000000013",
        discord_name: "jordanl",
        roblox_id: "1003",
        roblox_username: "JordanLee",
      },
    },
    {
      id: M4,
      email: "taylor@mantra.local",
      created_at: iso(-20 * 24 * 30),
      last_sign_in_at: iso(-240),
      user_metadata: {
        full_name: "Taylor Kim",
        discord_id: "900000000000000014",
        discord_name: "taylork",
        roblox_id: "1004",
        roblox_username: "TaylorKim",
      },
    },
    {
      id: MOD_USER,
      email: "mod@mantra.local",
      created_at: iso(-10 * 24 * 30),
      last_sign_in_at: iso(-45),
      user_metadata: {
        full_name: "Morgan Vale",
        discord_id: "900000000000000021",
        discord_name: "morganv",
        roblox_id: "1005",
        roblox_username: "MorganVale",
      },
    },
  ];

  const profiles = [
    {
      id: U,
      display_name: LOCAL_ADMIN_NAME,
      avatar_url: null,
      roblox_username: "LocalAdmin",
      plan: "ultra",
      workspace_limit_override: null,
      created_at: iso(-60 * 24 * 30),
      updated_at: iso(-5),
    },
    {
      id: M1,
      display_name: "Alex Rivera",
      avatar_url: null,
      roblox_username: "AlexRivera",
      plan: "pro",
      workspace_limit_override: null,
      created_at: iso(-55 * 24 * 30),
      updated_at: iso(-5),
    },
    {
      id: M2,
      display_name: "Sam Carter",
      avatar_url: null,
      roblox_username: "SamCarter",
      plan: "free",
      workspace_limit_override: null,
      created_at: iso(-50 * 24 * 30),
      updated_at: iso(-5),
    },
    {
      id: M3,
      display_name: "Jordan Lee",
      avatar_url: null,
      roblox_username: "JordanLee",
      plan: "free",
      workspace_limit_override: null,
      created_at: iso(-40 * 24 * 30),
      updated_at: iso(-5),
    },
    {
      id: M4,
      display_name: "Taylor Kim",
      avatar_url: null,
      roblox_username: "TaylorKim",
      plan: "free",
      workspace_limit_override: null,
      created_at: iso(-20 * 24 * 30),
      updated_at: iso(-5),
    },
    {
      id: MOD_USER,
      display_name: "Morgan Vale",
      avatar_url: null,
      roblox_username: "MorganVale",
      plan: "pro",
      workspace_limit_override: null,
      created_at: iso(-10 * 24 * 30),
      updated_at: iso(-5),
    },
  ];

  const workspaces = [
    {
      id: W,
      owner_id: U,
      name: "Mantra Test Group",
      description: "Seeded local workspace for trying every Mantra page.",
      icon_url: null,
      pending_icon_url: null,
      icon_status: "none",
      icon_review_note: null,
      icon_submitted_at: null,
      plan: "ultra",
      discord_server_id: "123456789012345678",
      roblox_group_id: "1234567",
      roblox_group_name: "Mantra Test Group",
      roblox_group_icon: null,
      roblox_verify_code: "LOCAL123",
      roblox_verified_at: iso(-60 * 24 * 20),
      roblox_api_key_cipher: null,
      roblox_api_key_hint: null,
      roblox_synced_at: iso(-30),
      link_code: "MANTRA1234",
      invite_code: "mantra-test",
      department_code: "DTEST1234",
      min_staff_rank: 1,
      activity_quota_minutes: 120,
      quota_mode: "both",
      moderation_commands_enabled: true,
      quota_points: 360,
      quota_report_enabled: true,
      quota_report_channel_id: "123456789012345685",
      quota_report_sent_at: null,
      nickname_template: "{roblox-name}",
      verification_enabled: true,
      role_sync_enabled: true,
      welcome_enabled: true,
      verified_role_id: "123456789012345680",
      unverified_role_id: null,
      welcome_channel_id: "123456789012345683",
      welcome_message: "Welcome to the server, {user}! Run /verify to link your Roblox account.",
      log_channel_id: "123456789012345686",
      session_channel_id: "123456789012345684",
      announce_channel_id: "123456789012345683",
      discord_guild_name: "Mantra Test Server",
      discord_guild_icon: null,
      discord_roles: DISCORD_ROLES,
      discord_channels: DISCORD_CHANNELS,
      bot_connected_at: iso(-60 * 24 * 15),
      game_key_hash: "local-dev-game-key-hash",
      alt_lock_enabled: false,
      alt_min_discord_days: 7,
      alt_min_roblox_days: 30,
      alt_require_verified: false,
      alt_action: "kick",
      alt_quarantine_role_id: null,
      auto_flag_enabled: true,
      flag_words: ["scam", "fake link"],
      suspended_at: null,
      suspended_reason: null,
      rank_access: {},
      join_min_rank: 0,
      session_types: SESSION_TYPES,
      session_reminder_minutes: 15,
      command_rules: {},
      command_log_enabled: true,
      command_log_channel_id: "123456789012345686",
      adonis_enabled: true,
      adonis_channel_id: "123456789012345686",
      adonis_min_rank: 0,
      adonis_commands: [],
      adonis_review_enabled: true,
      adonis_review_commands: [
        "ban",
        "pban",
        "permban",
        "tempban",
        "timeban",
        "gameban",
        "serverban",
        "kick",
        "mute",
        "jail",
        "warn",
      ],
      appeals_enabled: true,
      appeal_message: "Tell us why this punishment should be undone.",
      staff_source: "roblox",
      staff_role_ids: [],
      music_enabled: true,
      music_tracks: [
        { title: "Levitating", artist: "Dua Lipa" },
        { title: "Blinding Lights", artist: "The Weeknd" },
        { title: "As It Was", artist: "Harry Styles" },
      ],
      member_limit_override: null,
      created_at: iso(-60 * 24 * 30),
      updated_at: iso(-30),
    },
    {
      id: "55555555-5555-4555-8555-555555555555",
      owner_id: M1,
      name: "Alex's Side Group",
      description: "A second workspace for the switcher.",
      plan: "pro",
      invite_code: "alex-side",
      link_code: "ALEX123456",
      department_code: "DALEX1234",
      discord_server_id: "123456789012345699",
      discord_guild_name: "Alex Server",
      discord_roles: DISCORD_ROLES,
      discord_channels: DISCORD_CHANNELS,
      roblox_group_id: "7654321",
      roblox_group_name: "Alex Side Group",
      bot_connected_at: iso(-60 * 24 * 5),
      created_at: iso(-60 * 24 * 10),
      updated_at: iso(-60 * 24 * 5),
    },
  ];
  // The second workspace needs the same default fields the app expects.
  const wDefaults = workspaces[0]!;
  for (const key of Object.keys(wDefaults)) {
    if (!(key in workspaces[1]!))
      (workspaces[1] as Row)[key] =
        key === "id" || key === "owner_id" || key === "name"
          ? (workspaces[1] as Row)[key]
          : structuredClone((wDefaults as Row)[key]);
  }
  (workspaces[1] as Row).id = "55555555-5555-4555-8555-555555555555";
  (workspaces[1] as Row).owner_id = M1;
  (workspaces[1] as Row).name = "Alex's Side Group";
  (workspaces[1] as Row).plan = "pro";

  const workspace_members = [
    {
      workspace_id: W,
      user_id: U,
      role: "owner",
      roblox_user_id: 9001,
      roblox_rank: 255,
      rank_checked_at: iso(-60),
      created_at: iso(-60 * 24 * 30),
    },
    {
      workspace_id: W,
      user_id: M1,
      role: "admin",
      roblox_user_id: 1001,
      roblox_rank: 200,
      rank_checked_at: iso(-60),
      created_at: iso(-55 * 24 * 30),
    },
    {
      workspace_id: W,
      user_id: M2,
      role: "manager",
      roblox_user_id: 1002,
      roblox_rank: 150,
      rank_checked_at: iso(-60),
      created_at: iso(-50 * 24 * 30),
    },
    {
      workspace_id: W,
      user_id: M3,
      role: "staff",
      roblox_user_id: 1003,
      roblox_rank: 50,
      rank_checked_at: iso(-60),
      created_at: iso(-40 * 24 * 30),
    },
    {
      workspace_id: W,
      user_id: M4,
      role: "staff",
      roblox_user_id: 1004,
      roblox_rank: 25,
      rank_checked_at: iso(-60),
      created_at: iso(-20 * 24 * 30),
    },
    {
      workspace_id: "55555555-5555-4555-8555-555555555555",
      user_id: M1,
      role: "owner",
      roblox_user_id: 1001,
      roblox_rank: 255,
      created_at: iso(-60 * 24 * 10),
    },
  ];

  const verified_accounts = [
    {
      discord_id: "900000000000000001",
      roblox_user_id: 9001,
      roblox_username: "LocalAdmin",
      user_id: U,
      method: "oauth",
      verified_at: iso(-60 * 24 * 20),
    },
    {
      discord_id: "900000000000000011",
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      user_id: M1,
      method: "oauth",
      verified_at: iso(-55 * 24 * 20),
    },
    {
      discord_id: "900000000000000012",
      roblox_user_id: 1002,
      roblox_username: "SamCarter",
      user_id: M2,
      method: "oauth",
      verified_at: iso(-50 * 24 * 20),
    },
    {
      discord_id: "900000000000000013",
      roblox_user_id: 1003,
      roblox_username: "JordanLee",
      user_id: M3,
      method: "oauth",
      verified_at: iso(-40 * 24 * 20),
    },
    {
      discord_id: "900000000000000014",
      roblox_user_id: 1004,
      roblox_username: "TaylorKim",
      user_id: M4,
      method: "oauth",
      verified_at: iso(-20 * 24 * 20),
    },
    {
      discord_id: "900000000000000021",
      roblox_user_id: 1005,
      roblox_username: "MorganVale",
      user_id: MOD_USER,
      method: "oauth",
      verified_at: iso(-10 * 24 * 20),
    },
  ];

  const platform_admins = [{ user_id: U, added_by: null, created_at: iso(-60 * 24 * 30) }];
  const site_staff = [
    {
      user_id: MOD_USER,
      role: "moderator",
      ranks: ["senior_staff", "senior_moderator"],
      added_by: U,
      created_at: iso(-10 * 24 * 30),
    },
    {
      user_id: M1,
      role: "staff",
      ranks: ["junior_staff"],
      added_by: U,
      created_at: iso(-10 * 24 * 30),
    },
  ];

  const plan_limits = [
    {
      plan: "free",
      name: "Free",
      price: "$0",
      tagline: "Everything a small team needs to run a group.",
      base_tier: "free",
      is_public: true,
      sort: 0,
      highlights: ["1 workspace", "Up to 5 staff", "Core moderation"],
      max_workspaces: 5,
      max_members: 5,
      api_requests_per_day: 500,
      custom_invite: false,
      auto_flag: false,
      auto_docs: false,
      custom_bot_token: false,
      feature_requests: false,
      session_reminders: false,
      slot_claims: false,
      leaderboard: false,
      custom_commands: false,
      quota_reports: false,
      max_custom_commands: 0,
      appeals: false,
      player_history: false,
      updated_at: iso(-60),
    },
    {
      plan: "pro",
      name: "Pro",
      price: "$4.99",
      tagline: "For established groups with a bigger staff team.",
      base_tier: "pro",
      is_public: true,
      sort: 10,
      highlights: ["More workspaces", "Weekly reports", "Appeals"],
      max_workspaces: 15,
      max_members: 20,
      api_requests_per_day: 5000,
      custom_invite: true,
      auto_flag: true,
      auto_docs: true,
      custom_bot_token: true,
      feature_requests: false,
      session_reminders: true,
      slot_claims: true,
      leaderboard: true,
      custom_commands: false,
      quota_reports: true,
      max_custom_commands: 0,
      appeals: true,
      player_history: true,
      updated_at: iso(-60),
    },
    {
      plan: "ultra",
      name: "Ultra",
      price: "$8.99",
      tagline: "For the biggest communities on Roblox.",
      base_tier: "ultra",
      is_public: true,
      sort: 20,
      highlights: ["Unlimited workspaces", "Custom commands", "Everything in Pro"],
      max_workspaces: null,
      max_members: null,
      api_requests_per_day: 50000,
      custom_invite: true,
      auto_flag: true,
      auto_docs: true,
      custom_bot_token: true,
      feature_requests: true,
      session_reminders: true,
      slot_claims: true,
      leaderboard: true,
      custom_commands: true,
      quota_reports: true,
      max_custom_commands: 25,
      appeals: true,
      player_history: true,
      updated_at: iso(-60),
    },
  ];

  const site_settings = [
    {
      id: 1,
      discord_client_id: "1583148258031566952",
      bot_last_seen: iso(-2),
      setup_dismissed_at: null,
      maintenance_mode: false,
      maintenance_message: "Mantra is getting an update. We'll be back shortly.",
      signups_enabled: true,
      workspace_creation_enabled: true,
      official_workspace_id: null,
      pro_price: "$4.99",
      ultra_price: "$8.99",
      push_public_key: null,
      updated_at: iso(-5),
    },
  ];

  const staff_members = [
    {
      id: "66666666-6666-4666-8666-666666666661",
      workspace_id: W,
      roblox_user_id: 9001,
      roblox_username: "LocalAdmin",
      display_name: "Local Admin",
      rank_number: 255,
      rank_name: "Owner",
      status: "active",
      notes: "Seeded local owner",
      discord_id: "900000000000000001",
      discord_username: "localadmin",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-60 * 24 * 25),
    },
    {
      id: "66666666-6666-4666-8666-666666666662",
      workspace_id: W,
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      display_name: "Alex Rivera",
      rank_number: 200,
      rank_name: "Admin",
      status: "active",
      notes: null,
      discord_id: "900000000000000011",
      discord_username: "alexr",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-55 * 24 * 25),
    },
    {
      id: "66666666-6666-4666-8666-666666666663",
      workspace_id: W,
      roblox_user_id: 1002,
      roblox_username: "SamCarter",
      display_name: "Sam Carter",
      rank_number: 150,
      rank_name: "Manager",
      status: "active",
      notes: null,
      discord_id: "900000000000000012",
      discord_username: "samc",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-50 * 24 * 25),
    },
    {
      id: "66666666-6666-4666-8666-666666666664",
      workspace_id: W,
      roblox_user_id: 1003,
      roblox_username: "JordanLee",
      display_name: "Jordan Lee",
      rank_number: 50,
      rank_name: "Staff",
      status: "loa",
      notes: "Away until next week",
      discord_id: "900000000000000013",
      discord_username: "jordanl",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-40 * 24 * 25),
    },
    {
      id: "66666666-6666-4666-8666-666666666665",
      workspace_id: W,
      roblox_user_id: 1004,
      roblox_username: "TaylorKim",
      display_name: "Taylor Kim",
      rank_number: 25,
      rank_name: "Trial Staff",
      status: "active",
      notes: null,
      discord_id: "900000000000000014",
      discord_username: "taylork",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-20 * 24 * 25),
    },
    {
      id: "66666666-6666-4666-8666-666666666666",
      workspace_id: W,
      roblox_user_id: 1005,
      roblox_username: "MorganVale",
      display_name: "Morgan Vale",
      rank_number: 150,
      rank_name: "Manager",
      status: "active",
      notes: null,
      discord_id: "900000000000000021",
      discord_username: "morganv",
      discord_avatar: null,
      source: "roblox",
      synced_at: iso(-30),
      created_at: iso(-10 * 24 * 25),
    },
  ];

  const sessions = [
    {
      id: "77777777-7777-4777-8777-777777777771",
      workspace_id: W,
      title: "Weekly Staff Training",
      kind: "Training",
      starts_at: iso(60 * 24),
      duration_minutes: 60,
      host_name: "Alex Rivera",
      description: "Run through moderation basics and the new review flow.",
      status: "scheduled",
      announced: true,
      created_by: U,
      host_user_id: M1,
      slots: [
        { name: "Co-host", user_id: U, member_name: "Local Admin" },
        { name: "Helper", user_id: null, member_name: null },
        { name: "Helper", user_id: null, member_name: null },
      ],
      reminded_at: null,
      created_at: iso(-60 * 24 * 2),
    },
    {
      id: "77777777-7777-4777-8777-777777777772",
      workspace_id: W,
      title: "Evening Shift",
      kind: "Shift",
      starts_at: iso(60 * 24 + 240),
      duration_minutes: 120,
      host_name: "Sam Carter",
      description: "Cover the in-game help desk.",
      status: "scheduled",
      announced: true,
      created_by: M2,
      host_user_id: M2,
      slots: [
        { name: "Co-host", user_id: M1, member_name: "Alex Rivera" },
        { name: "Helper", user_id: M3, member_name: "Jordan Lee" },
        { name: "Helper", user_id: null, member_name: null },
      ],
      reminded_at: null,
      created_at: iso(-60 * 24),
    },
    {
      id: "77777777-7777-4777-8777-777777777773",
      workspace_id: W,
      title: "Moderator Interview",
      kind: "Interview",
      starts_at: iso(60 * 24 * 3),
      duration_minutes: 45,
      host_name: "Local Admin",
      description: "Interview for a new moderator.",
      status: "live",
      announced: false,
      created_by: U,
      host_user_id: U,
      slots: [{ name: "Interviewer", user_id: M2, member_name: "Sam Carter" }],
      reminded_at: null,
      created_at: iso(-60 * 24),
    },
    {
      id: "77777777-7777-4777-8777-777777777774",
      workspace_id: W,
      title: "Last Week's Team Meeting",
      kind: "Meeting",
      starts_at: iso(-60 * 24 * 3),
      duration_minutes: 60,
      host_name: "Alex Rivera",
      description: "Monthly catch-up.",
      status: "completed",
      announced: true,
      created_by: U,
      host_user_id: M1,
      slots: [],
      reminded_at: null,
      created_at: iso(-60 * 24 * 5),
    },
  ];

  const wall_posts = [
    {
      id: "88888888-8888-4888-8888-888888888881",
      workspace_id: W,
      author_id: U,
      author_name: "Local Admin",
      content:
        "Welcome to the seeded test workspace! Try the sidebar, moderation pages and admin portal.",
      pinned: true,
      created_at: iso(-120),
    },
    {
      id: "88888888-8888-4888-8888-888888888882",
      workspace_id: W,
      author_id: M2,
      author_name: "Sam Carter",
      content: "Shift slots for Friday are open. Claim one if you can help.",
      pinned: false,
      created_at: iso(-60 * 5),
    },
    {
      id: "88888888-8888-4888-8888-888888888883",
      workspace_id: W,
      author_id: M3,
      author_name: "Jordan Lee",
      content: "I'll be on leave until Monday. Thanks!",
      pinned: false,
      created_at: iso(-60 * 22),
    },
  ];

  const announcements = [
    {
      id: "99999999-9999-4999-8999-999999999991",
      workspace_id: W,
      title: "New review flow is live",
      body: "Punishments now go to a review queue. Add evidence to every case so reviewers can approve it.",
      author_id: U,
      author_name: "Local Admin",
      author_avatar_url: null,
      pinned: true,
      require_ack: true,
      posted_to_discord: true,
      created_at: iso(-60 * 24 * 2),
    },
    {
      id: "99999999-9999-4999-8999-999999999992",
      workspace_id: W,
      title: "Weekly report settings",
      body: "Admins can pick a Discord channel and weekday for the weekly activity report on the Integrations page.",
      author_id: M1,
      author_name: "Alex Rivera",
      author_avatar_url: null,
      pinned: false,
      require_ack: false,
      posted_to_discord: false,
      created_at: iso(-60 * 20),
    },
  ];
  const announcement_reads = [
    { announcement_id: "99999999-9999-4999-8999-999999999991", user_id: M1, read_at: iso(-60) },
    { announcement_id: "99999999-9999-4999-8999-999999999991", user_id: M2, read_at: iso(-50) },
  ];

  const notices = [
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      workspace_id: W,
      member_name: "Jordan Lee",
      reason: "Family trip, away for the weekend.",
      starts_on: day(-1),
      ends_on: day(3),
      status: "approved",
      created_by: M3,
      reviewed_by: U,
      created_at: iso(-60 * 30),
    },
    {
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
      workspace_id: W,
      member_name: "Taylor Kim",
      reason: "Exam week, need a few days off.",
      starts_on: day(2),
      ends_on: day(5),
      status: "pending",
      created_by: M4,
      reviewed_by: null,
      created_at: iso(-60 * 4),
    },
  ];

  const staff_actions = [
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
      workspace_id: W,
      target_name: "Taylor Kim",
      target_roblox_id: 1004,
      kind: "promotion",
      reason: "Passed trial with great activity.",
      from_rank: "Trial Staff",
      to_rank: "Staff",
      created_by: U,
      created_by_name: "Local Admin",
      created_at: iso(-60 * 24 * 3),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
      workspace_id: W,
      target_name: "Jordan Lee",
      target_roblox_id: 1003,
      kind: "warning",
      reason: "Missed two scheduled shifts.",
      from_rank: null,
      to_rank: null,
      created_by: M1,
      created_by_name: "Alex Rivera",
      created_at: iso(-60 * 24 * 2),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3",
      workspace_id: W,
      target_name: "Sam Carter",
      target_roblox_id: 1002,
      kind: "promotion",
      reason: "Took over the evening shift rota.",
      from_rank: "Staff",
      to_rank: "Manager",
      created_by: U,
      created_by_name: "Local Admin",
      created_at: iso(-60 * 24 * 6),
    },
    {
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4",
      workspace_id: W,
      target_name: "Alex Rivera",
      target_roblox_id: 1001,
      kind: "note",
      reason: "Helped set up the Discord bot.",
      from_rank: null,
      to_rank: null,
      created_by: U,
      created_by_name: "Local Admin",
      created_at: iso(-60 * 12),
    },
  ];

  const documents = [
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      workspace_id: W,
      title: "Staff Handbook",
      category: "General",
      content:
        "Welcome to the team.\n\n1. Be active every week.\n2. Log every punishment.\n3. Ask a manager if you are unsure.\n\nThis is sample text for the local workspace.",
      updated_by: U,
      created_at: iso(-60 * 24 * 20),
      updated_at: iso(-60 * 24 * 2),
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
      workspace_id: W,
      title: "Moderation Guide",
      category: "Moderation",
      content:
        "Use the lowest punishment that fits the rule break.\n\nAlways add evidence to a ban or kick. If a case is declined, the game undoes the action.",
      updated_by: M1,
      created_at: iso(-60 * 24 * 15),
      updated_at: iso(-60 * 24),
    },
    {
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc3",
      workspace_id: W,
      title: "Training Checklist",
      category: "Training",
      content: "Learn the commands.\nPractice a review case.\nShadow a shift.",
      updated_by: M2,
      created_at: iso(-60 * 24 * 10),
      updated_at: iso(-60 * 8),
    },
  ];

  const role_binds = [
    {
      id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd1",
      workspace_id: W,
      min_rank: 1,
      max_rank: 99,
      discord_role_id: "123456789012345681",
      discord_role_name: "Staff",
      created_at: iso(-60 * 24 * 20),
    },
    {
      id: "dddddddd-dddd-4ddd-8ddd-ddddddddddd2",
      workspace_id: W,
      min_rank: 100,
      max_rank: 255,
      discord_role_id: "123456789012345682",
      discord_role_name: "Management",
      created_at: iso(-60 * 24 * 20),
    },
  ];

  const mod_cases = [
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1",
      number: 1041,
      workspace_id: W,
      kind: "warn",
      target_name: "RobloxPlayer01",
      target_discord_id: "900000000000001001",
      target_roblox_id: 5001,
      reason: "Spamming in the game chat.",
      duration_minutes: null,
      moderator_name: "Local Admin",
      source: "dashboard",
      created_at: iso(-60 * 2),
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2",
      number: 1042,
      workspace_id: W,
      kind: "timeout",
      target_name: "RobloxPlayer02",
      target_discord_id: "900000000000001002",
      target_roblox_id: 5002,
      reason: "Repeated rule breaks after a warning.",
      duration_minutes: 60,
      moderator_name: "Alex Rivera",
      source: "discord",
      created_at: iso(-60 * 8),
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3",
      number: 1043,
      workspace_id: W,
      kind: "kick",
      target_name: "RobloxPlayer03",
      target_discord_id: "900000000000001003",
      target_roblox_id: 5003,
      reason: "Inappropriate username.",
      duration_minutes: null,
      moderator_name: "Sam Carter",
      source: "discord",
      created_at: iso(-60 * 20),
    },
    {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4",
      number: 1044,
      workspace_id: W,
      kind: "note",
      target_name: "RobloxPlayer01",
      target_discord_id: "900000000000001001",
      target_roblox_id: 5001,
      reason: "Apologised in the next session.",
      duration_minutes: null,
      moderator_name: "Local Admin",
      source: "dashboard",
      created_at: iso(-60 * 30),
    },
  ];

  const adonis_logs = [
    {
      id: 9001,
      workspace_id: W,
      roblox_user_id: 9001,
      roblox_username: "LocalAdmin",
      roblox_rank: 255,
      admin_level: 200,
      command: "ban",
      args: "RobloxPlayer04 7 days",
      message: null,
      server_id: "srv-local-1",
      place_id: 123456,
      target_user_id: 5004,
      target_username: "RobloxPlayer04",
      is_punishment: true,
      review_status: "needs_evidence",
      evidence: [
        {
          kind: "link",
          name: "Sample evidence",
          url: tinyPng,
          added_by: "Local Admin",
          added_at: iso(-60),
        },
      ],
      evidence_note: null,
      reviewed_by: null,
      reviewed_by_name: null,
      reviewed_at: null,
      review_note: null,
      reversal_status: "none",
      reversal_result: null,
      created_at: iso(-60 * 1),
      posted_at: null,
    },
    {
      id: 9002,
      workspace_id: W,
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      roblox_rank: 200,
      admin_level: 150,
      command: "kick",
      args: "RobloxPlayer02",
      message: null,
      server_id: "srv-local-1",
      place_id: 123456,
      target_user_id: 5002,
      target_username: "RobloxPlayer02",
      is_punishment: true,
      review_status: "pending",
      evidence: [
        {
          kind: "link",
          name: "Chat screenshot",
          url: tinyPng,
          added_by: "Alex Rivera",
          added_at: iso(-60 * 3),
        },
      ],
      evidence_note: "Kicked after two warnings.",
      reviewed_by: null,
      reviewed_by_name: null,
      reviewed_at: null,
      review_note: null,
      reversal_status: "none",
      reversal_result: null,
      created_at: iso(-60 * 4),
      posted_at: null,
    },
    {
      id: 9003,
      workspace_id: W,
      roblox_user_id: 1002,
      roblox_username: "SamCarter",
      roblox_rank: 150,
      admin_level: 100,
      command: "mute",
      args: "RobloxPlayer05 30 minutes",
      message: null,
      server_id: "srv-local-1",
      place_id: 123456,
      target_user_id: 5005,
      target_username: "RobloxPlayer05",
      is_punishment: true,
      review_status: "needs_evidence",
      evidence: [],
      evidence_note: null,
      reviewed_by: null,
      reviewed_by_name: null,
      reviewed_at: null,
      review_note: null,
      reversal_status: "none",
      reversal_result: null,
      created_at: iso(-60 * 7),
      posted_at: null,
    },
    {
      id: 9004,
      workspace_id: W,
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      roblox_rank: 200,
      admin_level: 150,
      command: "warn",
      args: "RobloxPlayer01 spam",
      message: null,
      server_id: "srv-local-1",
      place_id: 123456,
      target_user_id: 5001,
      target_username: "RobloxPlayer01",
      is_punishment: true,
      review_status: "approved",
      evidence: [
        {
          kind: "link",
          name: "Log excerpt",
          url: tinyPng,
          added_by: "Alex Rivera",
          added_at: iso(-60 * 24),
        },
      ],
      evidence_note: "Clear spam in the logs.",
      reviewed_by: U,
      reviewed_by_name: "Local Admin",
      reviewed_at: iso(-60 * 20),
      review_note: "Looks good.",
      reversal_status: "not_needed",
      reversal_result: null,
      created_at: iso(-60 * 26),
      posted_at: null,
    },
    {
      id: 9005,
      workspace_id: W,
      roblox_user_id: 1003,
      roblox_username: "JordanLee",
      roblox_rank: 50,
      admin_level: 50,
      command: "bring",
      args: "LocalAdmin",
      message: null,
      server_id: "srv-local-1",
      place_id: 123456,
      target_user_id: 9001,
      target_username: "LocalAdmin",
      is_punishment: false,
      review_status: "none",
      evidence: [],
      evidence_note: null,
      reviewed_by: null,
      reviewed_by_name: null,
      reviewed_at: null,
      review_note: null,
      reversal_status: "none",
      reversal_result: null,
      created_at: iso(-60 * 12),
      posted_at: null,
    },
  ];

  const appeals = [
    {
      id: "ffffffff-ffff-4fff-8fff-fffffffffff1",
      workspace_id: W,
      adonis_log_id: 9002,
      mod_case_id: null,
      user_id: null,
      roblox_user_id: 5002,
      roblox_username: "RobloxPlayer02",
      discord_id: "900000000000001002",
      reason: "I did not mean to break the rules and I have read them now.",
      status: "pending",
      decided_by: null,
      decided_by_name: null,
      decision_note: null,
      created_at: iso(-60 * 2),
      decided_at: null,
    },
    {
      id: "ffffffff-ffff-4fff-8fff-fffffffffff2",
      workspace_id: W,
      adonis_log_id: null,
      mod_case_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3",
      user_id: null,
      roblox_user_id: 5003,
      roblox_username: "RobloxPlayer03",
      discord_id: "900000000000001003",
      reason: "My username was changed and I would like to rejoin.",
      status: "accepted",
      decided_by: U,
      decided_by_name: "Local Admin",
      decision_note: "Username fixed.",
      created_at: iso(-60 * 24 * 2),
      decided_at: iso(-60 * 24),
    },
  ];

  const game_actions = [
    {
      id: 7001,
      workspace_id: W,
      adonis_log_id: 9003,
      kind: "unmute",
      source_command: "mute",
      target_user_id: 5005,
      target_username: "RobloxPlayer05",
      status: "done",
      result: "Unmuted in game",
      created_at: iso(-60 * 6),
      sent_at: iso(-60 * 6),
      done_at: iso(-60 * 6),
    },
  ];

  const activity_logs = [
    {
      id: 1,
      workspace_id: W,
      roblox_user_id: 9001,
      roblox_username: "LocalAdmin",
      started_at: iso(-60 * 24),
      ended_at: iso(-60 * 22),
      minutes: 120,
      source: "game",
    },
    {
      id: 2,
      workspace_id: W,
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      started_at: iso(-60 * 30),
      ended_at: iso(-60 * 26),
      minutes: 240,
      source: "game",
    },
    {
      id: 3,
      workspace_id: W,
      roblox_user_id: 1002,
      roblox_username: "SamCarter",
      started_at: iso(-60 * 50),
      ended_at: iso(-60 * 48),
      minutes: 120,
      source: "game",
    },
    {
      id: 4,
      workspace_id: W,
      roblox_user_id: 1003,
      roblox_username: "JordanLee",
      started_at: iso(-60 * 28),
      ended_at: iso(-60 * 27),
      minutes: 60,
      source: "game",
    },
    {
      id: 5,
      workspace_id: W,
      roblox_user_id: 1004,
      roblox_username: "TaylorKim",
      started_at: iso(-60 * 20),
      ended_at: iso(-60 * 18),
      minutes: 120,
      source: "game",
    },
  ];

  const message_activity = [
    {
      workspace_id: W,
      discord_id: "900000000000000001",
      day: day(0),
      roblox_user_id: 9001,
      roblox_username: "LocalAdmin",
      messages: 24,
    },
    {
      workspace_id: W,
      discord_id: "900000000000000011",
      day: day(0),
      roblox_user_id: 1001,
      roblox_username: "AlexRivera",
      messages: 42,
    },
    {
      workspace_id: W,
      discord_id: "900000000000000012",
      day: day(-1),
      roblox_user_id: 1002,
      roblox_username: "SamCarter",
      messages: 18,
    },
    {
      workspace_id: W,
      discord_id: "900000000000000013",
      day: day(-1),
      roblox_user_id: 1003,
      roblox_username: "JordanLee",
      messages: 9,
    },
  ];

  const flags = [
    {
      id: "12121212-1212-4212-8212-121212121211",
      number: 301,
      workspace_id: W,
      scope: "workspace",
      source: "report",
      kind: "wall_post",
      target_id: "88888888-8888-4888-8888-888888888881",
      target_label: "Wall post by Local Admin",
      reason: "Someone reported this post as spam.",
      severity: "medium",
      status: "open",
      reported_by: M3,
      resolved_by: null,
      resolution_note: null,
      created_at: iso(-60 * 5),
      resolved_at: null,
    },
    {
      id: "12121212-1212-4212-8212-121212121212",
      number: 302,
      workspace_id: W,
      scope: "site",
      source: "auto",
      kind: "ticket",
      target_id: "1",
      target_label: "Support ticket #1",
      reason: "Reported a problem in another workspace.",
      severity: "high",
      status: "open",
      reported_by: M2,
      resolved_by: null,
      resolution_note: null,
      created_at: iso(-60 * 9),
      resolved_at: null,
    },
  ];

  const feature_requests = [
    {
      id: "13131313-1313-4313-8313-131313131311",
      number: 11,
      workspace_id: W,
      title: "Add a custom Discord command",
      details: "We would like a command that posts our shift rules.",
      kind: "bot",
      status: "submitted",
      admin_note: null,
      created_by: U,
      created_at: iso(-60 * 24),
      updated_at: iso(-60 * 24),
    },
  ];

  const support_tickets = [
    {
      id: "14141414-1414-4414-8414-141414141411",
      number: 1,
      user_id: M2,
      opener_name: "Sam Carter",
      opener_avatar_url: null,
      topic: "report",
      subject: "Player evading a ban",
      status: "open",
      created_at: iso(-60 * 10),
      updated_at: iso(-60 * 10),
      closed_at: null,
      claimed_by: null,
      claimed_name: null,
      rating: null,
    },
    {
      id: "14141414-1414-4414-8414-141414141412",
      number: 2,
      user_id: M3,
      opener_name: "Jordan Lee",
      opener_avatar_url: null,
      topic: "account",
      subject: "Cannot change my email",
      status: "answered",
      created_at: iso(-60 * 24),
      updated_at: iso(-60 * 20),
      closed_at: null,
      claimed_by: M1,
      claimed_name: "Alex Rivera",
      rating: null,
    },
    {
      id: "14141414-1414-4414-8414-141414141413",
      number: 3,
      user_id: U,
      opener_name: "Local Admin",
      opener_avatar_url: null,
      topic: "bot",
      subject: "Bot went offline",
      status: "closed",
      created_at: iso(-60 * 50),
      updated_at: iso(-60 * 40),
      closed_at: iso(-60 * 40),
      claimed_by: M1,
      claimed_name: "Alex Rivera",
      rating: null,
    },
  ];
  const staff_notes = [];
  const saved_replies = [];
  const support_messages = [
    {
      id: "15151515-1515-4515-8515-151515151511",
      ticket_id: "14141414-1414-4414-8414-141414141411",
      author_id: M2,
      author_name: "Sam Carter",
      author_avatar_url: null,
      from_staff: false,
      content: "This player keeps joining on new accounts.",
      created_at: iso(-60 * 10),
    },
    {
      id: "15151515-1515-4515-8515-151515151512",
      ticket_id: "14141414-1414-4414-8414-141414141411",
      author_id: U,
      author_name: "Local Admin",
      author_avatar_url: null,
      from_staff: true,
      content: "Thanks, we are looking into it.",
      created_at: iso(-60 * 9),
    },
  ];

  const support_requests = [
    {
      id: "16161616-1616-4616-8616-161616161611",
      name: "Guest Player",
      email: "guest@example.com",
      topic: "general",
      subject: "Question about plans",
      message: "What does the Pro plan include?",
      status: "new",
      created_at: iso(-60 * 12),
    },
  ];

  const plan_inquiries = [
    {
      id: "17171717-1717-4717-8717-171717171711",
      name: "Group Owner",
      email: "owner@example.com",
      group_name: "Example Group",
      plan: "ultra",
      message: "We have a large staff team and want to try Ultra.",
      status: "new",
      created_at: iso(-60 * 15),
    },
  ];

  const site_announcements = [
    {
      id: "18181818-1818-4818-8818-181818181811",
      title: "Mantra weekly report bot is ready",
      body: "Admins can now set a weekly activity report on the Integrations page.",
      tone: "info",
      active: true,
      created_by: U,
      created_at: iso(-60 * 24),
    },
  ];

  const site_team = [
    {
      id: "19191919-1919-4919-8919-191919191911",
      user_id: U,
      name: "Local Admin",
      role: "Founder",
      bio: "Runs the local test workspace.",
      avatar_url: null,
      roblox_username: "LocalAdmin",
      link: null,
      is_founder: true,
      position: 0,
      created_at: iso(-60 * 24 * 30),
    },
  ];

  const site_pages = [
    {
      slug: "privacy",
      title: "Privacy Policy",
      body: "",
      updated_by: U,
      updated_at: iso(-60 * 24 * 10),
    },
    {
      slug: "terms",
      title: "Terms of Service",
      body: "",
      updated_by: U,
      updated_at: iso(-60 * 24 * 10),
    },
  ];

  const notifications = [
    {
      id: "20202020-2020-4020-8020-202020202011",
      user_id: U,
      kind: "action",
      title: "You were promoted to Owner",
      body: "Welcome to the seeded workspace.",
      link: `/w/${W}`,
      workspace_id: W,
      read_at: null,
      created_at: iso(-60 * 2),
      style: "success",
      sender: "Mantra",
      pushed_at: iso(-60 * 2),
    },
    {
      id: "20202020-2020-4020-8020-202020202012",
      user_id: U,
      kind: "support",
      title: "Support replied to ticket #1",
      body: "Thanks, we are looking into it.",
      link: "/support",
      workspace_id: null,
      read_at: null,
      created_at: iso(-60 * 8),
      style: "info",
      sender: "Mantra",
      pushed_at: null,
    },
    {
      id: "20202020-2020-4020-8020-202020202013",
      user_id: M2,
      kind: "info",
      title: "Welcome to Mantra",
      body: "Your workspace is ready.",
      link: "/dashboard",
      workspace_id: null,
      read_at: null,
      created_at: iso(-60 * 24),
      style: "info",
      sender: "Mantra",
      pushed_at: null,
    },
  ];

  const workspace_servers = [
    {
      guild_id: "123456789012345678",
      workspace_id: W,
      kind: "main",
      name: "Mantra Test Server",
      icon_url: null,
      member_count: 142,
      linked_at: iso(-60 * 24 * 15),
    },
    {
      guild_id: "123456789012345699",
      workspace_id: "55555555-5555-4555-8555-555555555555",
      kind: "main",
      name: "Alex Server",
      icon_url: null,
      member_count: 58,
      linked_at: iso(-60 * 24 * 5),
    },
  ];

  const rank_roles = [
    {
      workspace_id: W,
      roblox_rank: 255,
      roblox_role_name: "Owner",
      name: "Owner",
      color: 0x2f6b45,
      hoist: true,
      enabled: true,
      discord_role_id: "123456789012345682",
      created_by_mantra: false,
      updated_at: iso(-60 * 24 * 10),
    },
    {
      workspace_id: W,
      roblox_rank: 200,
      roblox_role_name: "Admin",
      name: "Admin",
      color: 0xc27a12,
      hoist: true,
      enabled: true,
      discord_role_id: "123456789012345682",
      created_by_mantra: false,
      updated_at: iso(-60 * 24 * 10),
    },
    {
      workspace_id: W,
      roblox_rank: 150,
      roblox_role_name: "Manager",
      name: "Manager",
      color: 0x2f7fe0,
      hoist: true,
      enabled: true,
      discord_role_id: "123456789012345681",
      created_by_mantra: false,
      updated_at: iso(-60 * 24 * 10),
    },
    {
      workspace_id: W,
      roblox_rank: 50,
      roblox_role_name: "Staff",
      name: "Staff",
      color: 0x2f9a4a,
      hoist: false,
      enabled: true,
      discord_role_id: "123456789012345681",
      created_by_mantra: false,
      updated_at: iso(-60 * 24 * 10),
    },
  ];

  const workspace_roles = [
    {
      id: "31313131-3131-4131-8131-313131313111",
      workspace_id: W,
      name: "Trainer",
      color: 0x2ecc71,
      hoist: true,
      ranks: [150],
      perms: ["sessions", "attend"],
      in_discord: true,
      discord_role_id: "123456789012345681",
      created_by_mantra: false,
      sync_note: null,
      created_at: iso(-60 * 24 * 5),
      updated_at: iso(-60 * 24),
    },
    {
      id: "31313131-3131-4131-8131-313131313112",
      workspace_id: W,
      name: "Event Host",
      color: 0xe91e63,
      hoist: false,
      ranks: [],
      perms: ["sessions"],
      in_discord: true,
      discord_role_id: null,
      created_by_mantra: false,
      sync_note: "The bot needs the Manage Roles permission.",
      created_at: iso(-60 * 24 * 4),
      updated_at: iso(-60 * 24),
    },
  ];
  const COPIED = "31313131-3131-4131-8131-313131313113";
  workspace_roles.push({
    id: COPIED,
    workspace_id: W,
    name: "Management",
    color: 0xc27a12,
    hoist: false,
    ranks: [],
    perms: ["announce"],
    in_discord: false,
    from_discord: true,
    discord_count: 4,
    discord_role_id: "123456789012345682",
    created_by_mantra: false,
    sync_note: null,
    created_at: iso(-60 * 24 * 3),
    updated_at: iso(-60 * 24),
  });
  const workspace_role_holders = [
    ["900000000000000011", "Alex Rivera"],
    ["900000000000000012", "Sam Carter"],
    ["900000000000000098", "Riley Stone"],
    ["900000000000000099", "Casey Brook"],
  ].map(([discord_id, name]) => ({
    role_id: COPIED,
    workspace_id: W,
    discord_id,
    name,
    avatar_url: null,
  }));
  const workspace_role_members = [
    {
      role_id: "31313131-3131-4131-8131-313131313112",
      workspace_id: W,
      user_id: M3,
      added_by: U,
      created_at: iso(-60 * 24),
    },
  ];
  const bot_jobs = [
    {
      id: "21212121-2121-4121-8121-212121212111",
      workspace_id: W,
      kind: "sync_all",
      payload: {},
      status: "done",
      result: "Synced 6 staff members",
      created_by: U,
      created_at: iso(-60 * 24),
      finished_at: iso(-60 * 24 + 1),
    },
    {
      id: "21212121-2121-4121-8121-212121212112",
      workspace_id: W,
      kind: "refresh_guild",
      payload: {},
      status: "done",
      result: "Refreshed roles and channels",
      created_by: U,
      created_at: iso(-60 * 10),
      finished_at: iso(-60 * 10 + 1),
    },
  ];

  const command_logs = [
    {
      id: 8001,
      workspace_id: W,
      guild_id: "123456789012345678",
      command: "verify",
      options: "",
      user_discord_id: "900000000000000011",
      user_name: "alexr",
      roblox_rank: 200,
      channel_id: "123456789012345683",
      allowed: true,
      note: null,
      created_at: iso(-60 * 3),
    },
    {
      id: 8002,
      workspace_id: W,
      guild_id: "123456789012345678",
      command: "promote",
      options: "TaylorKim",
      user_discord_id: "900000000000000011",
      user_name: "alexr",
      roblox_rank: 200,
      channel_id: "123456789012345684",
      allowed: true,
      note: null,
      created_at: iso(-60 * 6),
    },
    {
      id: 8003,
      workspace_id: W,
      guild_id: "123456789012345678",
      command: "ban",
      options: "RobloxPlayer02",
      user_discord_id: "900000000000000013",
      user_name: "jordanl",
      roblox_rank: 50,
      channel_id: "123456789012345684",
      allowed: false,
      note: "Rank too low",
      created_at: iso(-60 * 8),
    },
  ];

  const custom_commands = [
    {
      id: "22222222-2222-4222-8222-222222222231",
      workspace_id: W,
      name: "rules",
      description: "Show the server rules",
      response: "Be kind. Follow Roblox rules. Ask staff for help.",
      ephemeral: false,
      min_rank: 0,
      created_at: iso(-60 * 24),
    },
    {
      id: "22222222-2222-4222-8222-222222222232",
      workspace_id: W,
      name: "shift",
      description: "Explain how shifts work",
      response: "Claim a slot on the Sessions page, then join the voice channel at the start time.",
      ephemeral: true,
      min_rank: 0,
      created_at: iso(-60 * 24),
    },
  ];

  const api_keys = [
    {
      id: "23232323-2323-4232-8232-232323232311",
      workspace_id: W,
      name: "Test key",
      prefix: "mk_live_local01",
      key_hash: "local-hash-1",
      created_by: U,
      created_at: iso(-60 * 24),
      last_used_at: iso(-60 * 2),
      revoked_at: null,
    },
  ];
  const api_usage = [{ workspace_id: W, day: new Date().toISOString().slice(0, 10), count: 12 }];

  const workspace_reports = [
    {
      workspace_id: W,
      enabled: true,
      channel_id: "123456789012345685",
      weekday: 1,
      last_posted_at: iso(-60 * 24 * 3),
      updated_at: iso(-60 * 24 * 5),
    },
  ];

  const modbot_settings = [
    {
      id: 1,
      guild_id: "123456789012345678",
      guild_name: "Mantra Test Server",
      log_channel_id: "123456789012345686",
      updates_channel_id: "123456789012345683",
      mod_role_ids: ["123456789012345681"],
      automations: {
        spam: { enabled: true, messages: 6, seconds: 8, action: "timeout", minutes: 10 },
        invites: { enabled: true, action: "delete" },
        mentions: { enabled: true, max: 5, action: "timeout", minutes: 10 },
        words: { enabled: false, list: [], action: "delete" },
        caps: { enabled: false, percent: 70, min_length: 12, action: "delete" },
        new_accounts: { enabled: false, min_days: 7, action: "kick" },
      },
      discord_channels: DISCORD_CHANNELS,
      discord_roles: DISCORD_ROLES,
      bot_last_seen: iso(-2),
      client_id: "1583148258031566952",
      bot_name: "Mantra Moderation",
      bot_avatar: null,
      updated_at: iso(-60),
    },
  ];

  const modbot_servers = [
    {
      guild_id: "123456789012345678",
      name: "Mantra Test Server",
      icon_url: null,
      member_count: 142,
      is_main: true,
      enabled: true,
      leave_requested: false,
      log_channel_id: "123456789012345686",
      updates_channel_id: "123456789012345683",
      mod_role_ids: ["123456789012345681"],
      automations: modbot_settings[0]!.automations,
      discord_channels: DISCORD_CHANNELS,
      discord_roles: DISCORD_ROLES,
      review_enabled: true,
      review_channel_id: "123456789012345684",
      reviewer_role_ids: ["123456789012345682"],
      added_at: iso(-60 * 24 * 20),
      updated_at: iso(-60),
    },
    {
      guild_id: "123456789012345699",
      name: "Alex Server",
      icon_url: null,
      member_count: 58,
      is_main: false,
      enabled: true,
      leave_requested: false,
      log_channel_id: "123456789012345686",
      updates_channel_id: null,
      mod_role_ids: ["123456789012345681"],
      automations: modbot_settings[0]!.automations,
      discord_channels: DISCORD_CHANNELS,
      discord_roles: DISCORD_ROLES,
      review_enabled: false,
      review_channel_id: null,
      reviewer_role_ids: [],
      added_at: iso(-60 * 24 * 5),
      updated_at: iso(-60),
    },
  ];

  const modbot_cases = [
    {
      id: "24242424-2424-4424-8424-242424242421",
      number: 501,
      guild_id: "123456789012345678",
      user_id: "900000000000001001",
      user_name: "RobloxPlayer01",
      user_avatar: null,
      moderator_id: "900000000000000001",
      moderator_name: "Local Admin",
      moderator_avatar: null,
      action: "warn",
      reason: "Spamming in general.",
      duration_minutes: null,
      source: "command",
      automation: null,
      review_status: "pending",
      evidence: [],
      moderator_note: "Second warning this week.",
      reviewer_id: null,
      reviewer_name: null,
      review_note: null,
      reviewed_at: null,
      review_channel_id: "123456789012345684",
      review_message_id: "123456789012345700",
      review_dirty: false,
      undo_result: null,
      created_at: iso(-60 * 2),
    },
    {
      id: "24242424-2424-4424-8424-242424242422",
      number: 502,
      guild_id: "123456789012345678",
      user_id: "900000000000001002",
      user_name: "RobloxPlayer02",
      user_avatar: null,
      moderator_id: "900000000000000011",
      moderator_name: "Alex Rivera",
      moderator_avatar: null,
      action: "timeout",
      reason: "Arguments after a warning.",
      duration_minutes: 60,
      source: "command",
      automation: null,
      review_status: "approved",
      evidence: [],
      moderator_note: null,
      reviewer_id: "900000000000000021",
      reviewer_name: "Morgan Vale",
      review_note: "Fair.",
      reviewed_at: iso(-60 * 5),
      review_channel_id: "123456789012345684",
      review_message_id: "123456789012345701",
      review_dirty: false,
      undo_result: null,
      created_at: iso(-60 * 8),
    },
    {
      id: "24242424-2424-4424-8424-242424242423",
      number: 503,
      guild_id: "123456789012345699",
      user_id: "900000000000001003",
      user_name: "RobloxPlayer03",
      user_avatar: null,
      moderator_id: "900000000000000011",
      moderator_name: "Alex Rivera",
      moderator_avatar: null,
      action: "delete",
      reason: "Invite link posted automatically.",
      duration_minutes: null,
      source: "automation",
      automation: "invites",
      review_status: "declined",
      evidence: [],
      moderator_note: null,
      reviewer_id: "900000000000000021",
      reviewer_name: "Morgan Vale",
      review_note: "Not a real invite.",
      reviewed_at: iso(-60 * 12),
      review_channel_id: "123456789012345684",
      review_message_id: "123456789012345702",
      review_dirty: false,
      undo_result: null,
      created_at: iso(-60 * 15),
    },
  ];
  const mantra_updates = [
    {
      id: "25252525-2525-4525-8525-252525252511",
      title: "Weekly activity reports",
      body: "Set a channel and weekday on the Integrations page.",
      kind: "new",
      status: "posted",
      message_url: null,
      error: null,
      created_by: U,
      created_at: iso(-60 * 24),
      posted_at: iso(-60 * 23),
      posted_count: 1,
    },
    {
      id: "25252525-2525-4525-8525-252525252512",
      title: "Draft: faster moderation review",
      body: "A draft update that has not been posted yet.",
      kind: "improved",
      status: "draft",
      message_url: null,
      error: null,
      created_by: U,
      created_at: iso(-60 * 4),
      posted_at: null,
      posted_count: 0,
    },
  ];

  // Running the team: trainings, attendance, tasks, channels, rules and the checklist.
  const T1 = "31313131-3131-4131-8131-313131313131";
  const T2 = "31313131-3131-4131-8131-313131313132";
  const S4 = "77777777-7777-4777-8777-777777777774";
  const C1 = "32323232-3232-4232-8232-323232323231";
  const C2 = "32323232-3232-4232-8232-323232323232";
  const C3 = "32323232-3232-4232-8232-323232323233";
  const C4 = "32323232-3232-4232-8232-323232323234";
  const trainings = [
    {
      id: T1,
      workspace_id: W,
      name: "Basic Training",
      description: "Commands, rules and how to talk to players.",
      required: true,
      created_at: iso(-60 * 24 * 9),
    },
    {
      id: T2,
      workspace_id: W,
      name: "Moderation Training",
      description: null,
      required: true,
      created_at: iso(-60 * 24 * 8),
    },
  ];
  const mark = (training_id: string, person: string, name: string, status: string) => ({
    training_id,
    workspace_id: W,
    person,
    name,
    status,
    marked_by_name: "Local Admin",
    marked_at: iso(-60 * 24 * 2),
  });
  const training_results = [
    mark(T1, "r1001", "AlexRivera", "passed"),
    mark(T2, "r1001", "AlexRivera", "passed"),
    mark(T1, "r1002", "SamCarter", "passed"),
    mark(T1, "r1004", "TaylorKim", "failed"),
  ];
  const here = (person: string, name: string, status: string, source = "web") => ({
    session_id: S4,
    workspace_id: W,
    person,
    name,
    status,
    source,
    marked_by_name: "AlexRivera",
    marked_at: iso(-60 * 24 * 3),
  });
  const session_attendance = [
    here("r1001", "AlexRivera", "present"),
    here("r1002", "SamCarter", "late", "game"),
    here("r1003", "JordanLee", "absent"),
  ];
  const chan = (id: string, kind: string, name: string, more: Row = {}) => ({
    id,
    workspace_id: W,
    kind,
    name,
    topic: null,
    min_role: "staff",
    read_only: false,
    user_limit: 0,
    dm_key: null,
    dm_users: [],
    dm_names: [],
    last_at: iso(-30),
    created_by: U,
    created_at: iso(-60 * 24 * 4),
    ...more,
  });
  const channels = [
    chan(C1, "text", "general", { topic: "Anything about the team" }),
    chan(C2, "text", "leadership", { min_role: "manager" }),
    chan(C3, "voice", "Staff lounge"),
    chan(C4, "dm", "Private message", {
      dm_key: `${M1}:${M2}`,
      dm_users: [M1, M2],
      dm_names: ["AlexRivera", "SamCarter"],
    }),
  ];
  const says = (
    channel_id: string,
    author_id: string,
    author_name: string,
    content: string,
    at: number,
    mentions: string[] = [],
  ) => ({
    id: crypto.randomUUID(),
    channel_id,
    workspace_id: W,
    author_id,
    author_name,
    content,
    mentions,
    reply_to: null,
    reply_name: null,
    reply_text: null,
    created_at: iso(at),
    edited_at: null,
  });
  const channel_messages = [
    says(
      C1,
      M1,
      "AlexRivera",
      "Training starts at 6 tonight. The plan is here: https://example.com/plan.",
      -60 * 26,
    ),
    says(C1, M2, "SamCarter", "I can co-host.", -95),
    says(C1, M2, "SamCarter", "Who else is coming?", -94),
    says(C1, M3, "JordanLee", "@LocalAdmin can you open the voice channel?", -40, [U]),
    says(C4, M1, "AlexRivera", "Can you take my shift on Friday?", -200),
    says(C4, M2, "SamCarter", "Sure, no problem.", -190),
  ];
  const staff_tasks = [
    {
      id: "34343434-3434-4434-8434-343434343431",
      workspace_id: W,
      title: "Host two shifts this week",
      details: "Send a screenshot of each one.",
      assignee_id: U,
      assignee_name: "LocalAdmin",
      due_at: iso(60 * 24 * 3),
      status: "open",
      proof: [],
      proof_note: null,
      sent_at: null,
      review_note: null,
      reviewed_by_name: null,
      reviewed_at: null,
      created_by: M1,
      created_by_name: "AlexRivera",
      created_at: iso(-60 * 5),
    },
    {
      id: "34343434-3434-4434-8434-343434343432",
      workspace_id: W,
      title: "Update the moderation guide",
      details: null,
      assignee_id: M2,
      assignee_name: "SamCarter",
      due_at: iso(-60 * 24),
      status: "review",
      proof: [{ kind: "link", name: "example.com/guide", url: "https://example.com/guide" }],
      proof_note: "I rewrote the part about appeals.",
      sent_at: iso(-60),
      review_note: null,
      reviewed_by_name: null,
      reviewed_at: null,
      created_by: U,
      created_by_name: "LocalAdmin",
      created_at: iso(-60 * 30),
    },
  ];
  const checklist_steps = [
    {
      id: "35353535-3535-4535-8535-353535353531",
      workspace_id: W,
      kind: "guide",
      title: "Read the handbook",
      body: null,
      document_id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      training_id: null,
      position: 0,
      created_at: iso(-60 * 24),
    },
    {
      id: "35353535-3535-4535-8535-353535353532",
      workspace_id: W,
      kind: "training",
      title: "Pass Basic Training",
      body: null,
      document_id: null,
      training_id: T1,
      position: 1,
      created_at: iso(-60 * 24),
    },
    {
      id: "35353535-3535-4535-8535-353535353533",
      workspace_id: W,
      kind: "session",
      title: "Join your first session",
      body: null,
      document_id: null,
      training_id: null,
      position: 2,
      created_at: iso(-60 * 24),
    },
  ];

  return {
    trainings,
    training_results,
    session_attendance,
    promotion_rules: [],
    promotion_decisions: [],
    staff_tasks,
    channels,
    channel_messages,
    channel_reads: [],
    voice_presence: [],
    channel_limits: [],
    channel_actions: [],
    interview_content: [],
    team_agreement_docs: [],
    team_agreements: [
      {
        id: "38383838-3838-4838-8838-383838383831",
        user_id: M2,
        name: "Sam Carter",
        avatar_url: null,
        discord_id: "900000000000000003",
        role: "Trial Staff Member",
        status: "signed",
        interview_id: null,
        rank_after: null,
        asked_by: U,
        asked_by_name: "Local Admin",
        version: 1,
        title: DEFAULT_AGREEMENT.title,
        body: DEFAULT_AGREEMENT.body,
        signed_name: "Sam Carter",
        signature: { kind: "typed" },
        ticks: TICKS,
        answered_at: iso(-60 * 5),
        tell: null,
        dm_state: "sent",
        created_at: iso(-60 * 8),
      },
    ],
    interviews: [
      {
        id: "37373737-3737-4737-8737-373737373731",
        user_id: M1,
        department: "moderator",
        name: "Alex Rivera",
        avatar_url: null,
        discord_id: "900000000000000002",
        status: "waiting",
        attempt: 1,
        docs_read: ["doc1", "doc2", "doc3", "doc4"],
        exam: [
          {
            text: "Someone spams a few messages for the first time. What fits best?",
            options: ["A warning", "A ban", "A kick", "Nothing, ever"],
            right: 0,
            picked: 0,
          },
          {
            text: "What has to be on every case?",
            options: ["A joke", "Proof and a clear reason", "Nothing, the number is enough"],
            right: 1,
            picked: 2,
          },
        ],
        exam_score: 50,
        exam_at: iso(-120),
        tickets: [
          {
            id: "t1",
            from: "Morgan",
            subject: "Banned for no reason",
            message: "I got banned from the Mantra server and I did NOTHING. Unban me now.",
            followUp: "ok maybe i sent a link but it was just a joke. so unban me?",
            lookFor: "Stays calm and explains how to appeal. Doesn't promise an unban.",
            reply: "Hi Morgan, sorry you're having a bad day. I'll have a look at the case.",
            followReply: "Thanks for being honest. You can appeal it, and someone else decides.",
            ending: "wait",
          },
        ],
        tickets_at: iso(-90),
        score: null,
        feedback: null,
        added_by: U,
        added_by_name: "Local Admin",
        decided_by_name: null,
        decided_at: null,
        role_state: "done",
        role_message: "Has In Training and Trial Moderator in Discord.",
        tell: null,
        created_at: iso(-60 * 26),
      },
    ],
    site_reviews: [
      {
        id: "36363636-3636-4636-8636-363636363631",
        user_id: M1,
        name: "Alex Rivera",
        avatar_url: null,
        title: "Mantra Test Group",
        body: "We stopped using three spreadsheets the week we moved to Mantra.",
        status: "live",
        position: 0,
        asked_by: U,
        answered_at: iso(-60 * 24),
        created_at: iso(-60 * 48),
      },
      {
        id: "36363636-3636-4636-8636-363636363632",
        user_id: U,
        name: "Local Admin",
        avatar_url: null,
        title: null,
        body: "Sessions finally fill up.",
        status: "asked",
        position: 1,
        asked_by: M1,
        answered_at: null,
        created_at: iso(-60),
      },
    ],
    game_places: [
      {
        workspace_id: W,
        universe_id: 13058,
        place_id: 1818,
        name: "Main Game",
        kind: "main",
        script_seen_at: iso(0),
        created_at: iso(-60 * 24),
      },
      {
        workspace_id: W,
        universe_id: 13059,
        place_id: 1819,
        name: "Training Center",
        kind: "training",
        script_seen_at: iso(0),
        created_at: iso(-60 * 24),
      },
      {
        workspace_id: W,
        universe_id: 13060,
        place_id: 1820,
        name: "Application Center",
        kind: "application",
        script_seen_at: null,
        created_at: iso(-60 * 24),
      },
    ],
    game_servers: [
      {
        workspace_id: W,
        server_id: "srv-1",
        universe_id: 13058,
        place_id: 1818,
        total: 24,
        staff: [1001, 1002],
        is_private: false,
        seen_at: iso(60 * 24),
      },
      {
        workspace_id: W,
        server_id: "srv-2",
        universe_id: 13058,
        place_id: 1818,
        total: 11,
        staff: [],
        is_private: false,
        seen_at: iso(60 * 24),
      },
      {
        workspace_id: W,
        server_id: "srv-3",
        universe_id: 13059,
        place_id: 1819,
        total: 6,
        staff: [1003],
        is_private: false,
        seen_at: iso(60 * 24),
      },
    ],
    coming_up: [
      {
        id: "37373737-3737-4737-8737-373737373731",
        workspace_id: W,
        title: "New training center opens",
        body: "Come and look around before Friday's training.",
        at: iso(60 * 24 * 4),
        all_day: true,
        created_by: U,
        created_by_name: "Local Admin",
        created_at: iso(-60),
      },
      {
        id: "37373737-3737-4737-8737-373737373732",
        workspace_id: W,
        title: "Staff uniforms",
        body: null,
        at: null,
        all_day: true,
        created_by: U,
        created_by_name: "Local Admin",
        created_at: iso(-60),
      },
    ],
    poll_votes: [],
    staff_of_week: [],
    rules_agreements: [],
    checklist_steps,
    checklist_done: [],
    // auth directory (not a public table, used by the mock auth.admin)
    __users: users,
    profiles,
    workspaces,
    workspace_members,
    verified_accounts,
    platform_admins,
    site_staff,
    plan_limits,
    site_settings,
    staff_members,
    sessions,
    wall_posts,
    announcements,
    announcement_reads,
    notices,
    staff_actions,
    documents,
    role_binds,
    mod_cases,
    adonis_logs,
    appeals,
    game_actions,
    activity_logs,
    message_activity,
    flags,
    feature_requests,
    support_tickets,
    support_messages,
    staff_notes,
    saved_replies,
    support_requests,
    plan_inquiries,
    site_announcements,
    site_team,
    site_pages,
    notifications,
    workspace_servers,
    rank_roles,
    workspace_roles,
    workspace_role_members,
    workspace_role_holders,
    bot_jobs,
    command_logs,
    custom_commands,
    api_keys,
    api_usage,
    workspace_reports,
    modbot_settings,
    modbot_servers,
    modbot_cases,
    mantra_updates,
    push_subscriptions: [],
    workspace_integrations: [],
    bot_tokens: [],
    account_pins: [],
    tickets: [],
  };
}

function store(): Db {
  const g = globalThis as unknown as { __mantraLocalDb?: Db };
  if (!g.__mantraLocalDb) g.__mantraLocalDb = seed();
  return g.__mantraLocalDb;
}

// ---------------------------------------------------------------------------
// Tiny PostgREST-style query builder for the mock client
// ---------------------------------------------------------------------------
const NUMBER_TABLES = new Set([
  "mod_cases",
  "support_tickets",
  "feature_requests",
  "flags",
  "modbot_cases",
]);

function clone<T>(value: T): T {
  return value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T);
}

function compare(a: any, b: any) {
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function matchesOr(row: Row, expr: string) {
  return expr.split(",").some((part) => {
    const m = part.trim().match(/^([a-z_][a-z0-9_]*)\.([a-z_]+)\.(.*)$/i);
    if (!m) return false;
    const [, col, op, raw] = m;
    const val = raw!.replace(/^["']|["']$/g, "");
    const cell = row[col!];
    if (op === "eq") return String(cell ?? "") === val;
    if (op === "ilike" || op === "like") {
      const needle = val.replace(/%/g, "").toLowerCase();
      return String(cell ?? "")
        .toLowerCase()
        .includes(needle);
    }
    return false;
  });
}

function project(row: Row, cols: string | null): Row {
  if (!cols || cols.trim() === "*") return clone(row);
  const out: Row = {};
  for (const piece of cols
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)) {
    if (piece === "*") {
      Object.assign(out, clone(row));
      continue;
    }
    const embed = piece.match(/^([a-z_][a-z0-9_]*):([a-z_][a-z0-9_]*)\(([^)]*)\)$/i);
    if (embed) {
      const [, alias, relTable, relCols] = embed;
      const fk = relTable === "workspaces" ? "workspace_id" : `${relTable!.replace(/s$/, "")}_id`;
      const targetId = row[fk];
      const match = (store()[relTable!] ?? []).find((r) => r.id === targetId);
      if (match) {
        const inner = relCols!.trim() === "*" ? clone(match) : project(match, relCols!);
        out[alias!] = inner;
      } else {
        out[alias!] = null;
      }
      continue;
    }
    out[piece] = row[piece] ?? null;
  }
  return out;
}

function conflictKeys(table: string, opts: any): string[] {
  const given = opts?.onConflict;
  if (typeof given === "string" && given.trim()) return given.split(",").map((s) => s.trim());
  if (table === "announcement_reads") return ["announcement_id", "user_id"];
  if (table === "rank_roles") return ["workspace_id", "roblox_rank"];
  if (table === "workspace_reports" || table === "bot_tokens") return ["workspace_id"];
  if (table === "workspace_members") return ["workspace_id", "user_id"];
  if (table === "support_messages" || table === "custom_commands") return ["id"];
  if (["platform_admins", "site_staff"].includes(table)) return ["user_id"];
  if (["profiles", "bot_jobs"].includes(table)) return ["id"];
  if (table === "site_pages") return ["slug"];
  return ["id"];
}

function withDefaults(table: string, row: Row): Row {
  const out = clone(row);
  const existing = store()[table] ?? [];
  if (table !== "site_settings" && table !== "modbot_settings" && !(table in out))
    out.id ??= crypto.randomUUID();
  if (table === "site_settings" || table === "modbot_settings") out.id ??= 1;
  if (out.id === undefined && !["announcement_reads", "api_usage", "website"].includes(table))
    out.id = crypto.randomUUID();
  if (out.created_at === undefined) out.created_at = new Date().toISOString();
  if (
    [
      "workspaces",
      "profiles",
      "documents",
      "plan_limits",
      "site_settings",
      "modbot_settings",
      "modbot_servers",
      "workspace_reports",
      "notifications",
    ].includes(table)
  ) {
    if (out.updated_at === undefined) out.updated_at = new Date().toISOString();
  }
  if (NUMBER_TABLES.has(table) && out.number === undefined) {
    out.number = existing.reduce((n, r) => Math.max(n, Number(r.number ?? 0)), 0) + 1;
  }
  if (table === "notifications") {
    out.style ??= "info";
    out.read_at ??= null;
  }
  return out;
}

class LocalQuery {
  table: string;
  verb: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  payload: any = null;
  opts: any = {};
  cols: string | null = null;
  wantsRows = false;
  countMode: "exact" | null = null;
  head = false;
  filters: Array<(r: Row) => boolean> = [];
  ors: string[] = [];
  orders: Array<{ col: string; ascending: boolean }> = [];
  max: number | null = null;
  cardinality: "single" | "maybeSingle" | null = null;

  constructor(table: string) {
    this.table = table;
  }

  select(cols = "*", opts: { count?: "exact" | null; head?: boolean } = {}) {
    this.cols = cols;
    this.countMode = opts.count ?? null;
    this.head = !!opts.head;
    if (this.verb === "select") this.wantsRows = true;
    else this.wantsRows = true;
    return this;
  }
  insert(payload: any, opts: any = {}) {
    this.verb = "insert";
    this.payload = payload;
    this.opts = opts;
    return this;
  }
  upsert(payload: any, opts: any = {}) {
    this.verb = "upsert";
    this.payload = payload;
    this.opts = opts;
    return this;
  }
  update(payload: any) {
    this.verb = "update";
    this.payload = payload;
    return this;
  }
  delete() {
    this.verb = "delete";
    return this;
  }
  eq(col: string, val: any) {
    this.filters.push((r) => r[col] === val);
    return this;
  }
  neq(col: string, val: any) {
    this.filters.push((r) => r[col] !== val);
    return this;
  }
  gt(col: string, val: any) {
    this.filters.push((r) => compare(r[col], val) > 0);
    return this;
  }
  gte(col: string, val: any) {
    this.filters.push((r) => compare(r[col], val) >= 0);
    return this;
  }
  lt(col: string, val: any) {
    this.filters.push((r) => compare(r[col], val) < 0);
    return this;
  }
  lte(col: string, val: any) {
    this.filters.push((r) => compare(r[col], val) <= 0);
    return this;
  }
  in(col: string, vals: any[]) {
    const list = (vals ?? []).map((v) => String(v));
    this.filters.push((r) => list.includes(String(r[col])));
    return this;
  }
  is(col: string, val: any) {
    this.filters.push((r) =>
      val === null ? r[col] === null || r[col] === undefined : r[col] === val,
    );
    return this;
  }
  not(col: string, op: string, val: any) {
    if (op === "is" && val === null)
      this.filters.push((r) => r[col] !== null && r[col] !== undefined);
    else this.filters.push((r) => r[col] !== val);
    return this;
  }
  ilike(col: string, pattern: string) {
    const needle = pattern.replace(/%/g, "").toLowerCase();
    this.filters.push((r) =>
      String(r[col] ?? "")
        .toLowerCase()
        .includes(needle),
    );
    return this;
  }
  like(col: string, pattern: string) {
    return this.ilike(col, pattern);
  }
  or(expr: string) {
    this.ors.push(expr);
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orders.push({ col, ascending: opts.ascending !== false });
    return this;
  }
  limit(n: number) {
    this.max = n;
    return this;
  }
  range(from: number, to: number) {
    this.filters.push(() => true);
    this.orders.push({ col: "__range", ascending: true });
    this.max = to - from + 1;
    return this;
  }
  single() {
    this.cardinality = "single";
    return this;
  }
  maybeSingle() {
    this.cardinality = "maybeSingle";
    return this;
  }

  private filteredRows(rows: Row[]) {
    return rows.filter(
      (r) => this.filters.every((f) => f(r)) && this.ors.every((expr) => matchesOr(r, expr)),
    );
  }

  private finish(rows: Row[], error: any = null) {
    if (error) return { data: null, error, count: null };
    let out: Row[] = rows;
    if (this.orders.length) {
      out = [...out].sort((a, b) => {
        for (const o of this.orders) {
          const c = compare(a[o.col], b[o.col]);
          if (c !== 0) return o.ascending ? c : -c;
        }
        return 0;
      });
    }
    const total = out.length;
    if (this.max !== null) out = out.slice(0, this.max);
    if (this.head) return { data: null, error: null, count: this.countMode ? total : null };
    let data: any = out.map((r) => project(r, this.cols));
    if (this.cardinality === "single") {
      if (data.length === 0) {
        return {
          data: null,
          error: {
            code: "PGRST116",
            message: "JSON object requested, multiple (or no) rows returned",
          },
          count: null,
        };
      }
      data = data[0];
    } else if (this.cardinality === "maybeSingle") {
      data = data[0] ?? null;
    }
    return { data, error: null, count: this.countMode ? total : null };
  }

  then<TResult1 = any, TResult2 = never>(
    onfulfilled?: ((value: any) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ) {
    return Promise.resolve(this.run()).then(onfulfilled, onrejected);
  }

  private run() {
    const db = store();
    const rows = db[this.table] ?? (db[this.table] = []);
    if (this.verb === "select") {
      return this.finish(this.filteredRows(rows));
    }
    if (this.verb === "insert") {
      const items = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p: Row) =>
        withDefaults(this.table, p),
      );
      rows.push(...items);
      if (!this.wantsRows) return this.finish([]);
      return this.finish(items);
    }
    if (this.verb === "upsert") {
      const items = (Array.isArray(this.payload) ? this.payload : [this.payload]) as Row[];
      const keys = conflictKeys(this.table, this.opts);
      const out: Row[] = [];
      for (const raw of items) {
        const item = withDefaults(this.table, raw);
        const existing = rows.find((r) =>
          keys.every((k) => String(r[k] ?? "") === String(item[k] ?? "")),
        );
        if (existing) {
          if (this.opts?.ignoreDuplicates) {
            out.push(existing);
            continue;
          }
          Object.assign(existing, item, {
            updated_at: existing.updated_at === undefined ? undefined : new Date().toISOString(),
          });
          if (existing.updated_at === undefined) delete existing.updated_at;
          out.push(existing);
        } else {
          // remove any duplicate keyed rows that do not have an id
          rows.push(item);
          out.push(item);
        }
      }
      if (!this.wantsRows) return this.finish([]);
      return this.finish(out);
    }
    const matched = this.filteredRows(rows);
    if (this.verb === "update") {
      for (const row of matched) {
        Object.assign(row, clone(this.payload));
        if ("updated_at" in row) row.updated_at = new Date().toISOString();
      }
      if (!this.wantsRows) return this.finish([]);
      return this.finish(matched);
    }
    if (this.verb === "delete") {
      const keep = rows.filter((r) => !matched.includes(r));
      db[this.table] = keep;
      if (!this.wantsRows) return this.finish([]);
      return this.finish(matched);
    }
    return this.finish([]);
  }
}

function rpc(name: string, args: Row = {}) {
  const db = store();
  const ok = (data: any = null) => ({ data, error: null });
  switch (name) {
    case "mantra_admin_exists":
      return ok(true);
    case "mantra_is_platform_admin":
    case "mantra_is_site_staff":
    case "mantra_is_site_moderator":
      return ok(true);
    case "mantra_site_role":
      return ok("admin");
    case "mantra_has_role":
      return ok(true);
    case "mantra_plan_has": {
      const ws = db.workspaces.find((w) => w.id === args.ws);
      const plan = db.plan_limits.find((p) => p.plan === (ws?.plan ?? "free"));
      return ok(!!(plan as Row | undefined)?.[args.feature]);
    }
    case "mantra_verify_self": {
      const row = db.verified_accounts.find((v) => v.user_id === LOCAL_ADMIN_ID);
      return ok(row ?? null);
    }
    case "mantra_create_api_key": {
      const key = `mk_live_local_${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
      db.api_keys.push({
        id: crypto.randomUUID(),
        workspace_id: args.ws,
        name: String(args.p_name ?? "API key"),
        prefix: key.slice(0, 14),
        key_hash: "local-dev-hash",
        created_by: LOCAL_ADMIN_ID,
        created_at: new Date().toISOString(),
        last_used_at: null,
        revoked_at: null,
      });
      return ok(key);
    }
    case "mantra_rotate_invite":
    case "mantra_set_invite_code": {
      const ws = db.workspaces.find((w) => w.id === args.ws);
      const code =
        name === "mantra_set_invite_code"
          ? String(args.p_code ?? "mantra-test")
          : `inv-${crypto.randomUUID().slice(0, 6)}`;
      if (ws) ws.invite_code = code;
      return ok(code);
    }
    case "mantra_rotate_game_key": {
      const key = `mk_${crypto.randomUUID().replace(/-/g, "")}`;
      const ws = db.workspaces.find((w) => w.id === args.ws);
      if (ws) ws.game_key_hash = "local-dev-game-key-hash";
      return ok(key);
    }
    case "mantra_join_workspace": {
      const ws = db.workspaces.find(
        (w) =>
          w.invite_code ===
          String(args.p_code ?? "")
            .toLowerCase()
            .trim(),
      );
      if (!ws)
        return { data: null, error: { code: "P0001", message: "That invite code does not exist" } };
      if (
        !db.workspace_members.some((m) => m.workspace_id === ws.id && m.user_id === LOCAL_ADMIN_ID)
      ) {
        db.workspace_members.push({
          workspace_id: ws.id,
          user_id: LOCAL_ADMIN_ID,
          role: "staff",
          created_at: new Date().toISOString(),
        });
      }
      return ok(ws.id);
    }
    case "mantra_admin_set_workspace_limit": {
      const p = db.profiles.find((x) => x.id === args.p_user);
      if (p) p.workspace_limit_override = args.p_limit;
      return ok();
    }
    case "mantra_admin_set_member_limit": {
      const w = db.workspaces.find((x) => x.id === args.p_workspace);
      if (w) w.member_limit_override = args.p_limit;
      return ok();
    }
    case "mantra_mod_suspend_workspace": {
      const w = db.workspaces.find((x) => x.id === args.p_workspace);
      if (w) {
        w.suspended_at = args.p_suspend ? new Date().toISOString() : null;
        w.suspended_reason = args.p_suspend ? String(args.p_reason ?? "").slice(0, 500) : null;
      }
      return ok();
    }
    case "mantra_admin_set_plan": {
      const w = db.workspaces.find((x) => x.id === args.p_workspace);
      if (w) w.plan = args.p_plan;
      return ok();
    }
    case "mantra_admin_set_admin": {
      if (args.p_admin) {
        if (!db.platform_admins.some((a) => a.user_id === args.p_user))
          db.platform_admins.push({
            user_id: args.p_user,
            added_by: LOCAL_ADMIN_ID,
            created_at: new Date().toISOString(),
          });
      } else db.platform_admins = db.platform_admins.filter((a) => a.user_id !== args.p_user);
      return ok();
    }
    case "mantra_admin_set_site_role": {
      db.platform_admins = db.platform_admins.filter((a) => a.user_id !== args.p_user);
      db.site_staff = db.site_staff.filter((a) => a.user_id !== args.p_user);
      if (args.p_role === "admin")
        db.platform_admins.push({
          user_id: args.p_user,
          added_by: LOCAL_ADMIN_ID,
          created_at: new Date().toISOString(),
        });
      else if (args.p_role === "moderator" || args.p_role === "staff")
        db.site_staff.push({
          user_id: args.p_user,
          role: args.p_role,
          added_by: LOCAL_ADMIN_ID,
          created_at: new Date().toISOString(),
        });
      return ok();
    }
    case "mantra_admin_delete_workspace": {
      db.workspaces = db.workspaces.filter((w) => w.id !== args.p_workspace);
      return ok();
    }
    case "mantra_admin_overview":
      return ok({
        users: db.profiles.length,
        workspaces: db.workspaces.length,
        verified: db.verified_accounts.length,
        bots: db.workspaces.filter((w) => w.bot_connected_at).length,
        activity_minutes_7d: db.activity_logs.reduce((n, a) => n + Number(a.minutes ?? 0), 0),
        admins: db.platform_admins.length,
        open_tickets: db.support_tickets.filter((t) => t.status !== "closed").length,
        mod_cases_7d: db.mod_cases.length,
        open_flags: db.flags.filter((f) => f.status === "open").length,
        pending_requests: db.feature_requests.filter((f) => f.status === "submitted").length,
      });
    case "mantra_admin_users":
      return ok(
        db.profiles.map((p) => ({
          ...p,
          id: p.id,
          display_name: p.display_name,
          avatar_url: p.avatar_url,
          roblox_username: p.roblox_username,
          providers: ["discord", "roblox"],
          created_at: p.created_at,
          last_sign_in_at: p.updated_at,
          site_role:
            p.id === LOCAL_ADMIN_ID
              ? "admin"
              : (db.site_staff.find((s) => s.user_id === p.id)?.role ?? null),
        })),
      );
    case "mantra_admin_workspaces":
      return ok(
        db.workspaces.map((w) => ({
          ...w,
          owner_name: db.profiles.find((p) => p.id === w.owner_id)?.display_name ?? null,
          members: db.workspace_members.filter((m) => m.workspace_id === w.id).length,
        })),
      );
    case "mantra_admin_update_settings":
    case "mantra_claim_first_admin":
      return ok();
    default:
      return ok(null);
  }
}

// ---------------------------------------------------------------------------
// Auth admin + storage stand-ins
// ---------------------------------------------------------------------------
function mockUsers() {
  const db = store();
  return (db.__users ?? []).map((u) => ({
    ...u,
    email_confirmed_at: u.created_at,
    app_metadata: { provider: "email", ...(u.app_metadata ?? {}) },
  }));
}

const mockAuth = {
  admin: {
    listUsers: async ({ page = 1, perPage = 1000 }: { page?: number; perPage?: number } = {}) => {
      const all = mockUsers();
      const start = (page - 1) * perPage;
      return {
        data: { users: all.slice(start, start + perPage), total: all.length, aud: "authenticated" },
        error: null,
      };
    },
    getUserById: async (id: string) => {
      const user = mockUsers().find((u) => u.id === id) ?? null;
      return user
        ? { data: { user }, error: null }
        : { data: { user: null }, error: { message: "User not found", status: 404 } };
    },
    updateUserById: async (id: string, patch: Row) => {
      const db = store();
      const user = (db.__users ?? []).find((u) => u.id === id);
      if (!user) return { data: { user: null }, error: { message: "User not found" } };
      if (patch.user_metadata)
        user.user_metadata = { ...user.user_metadata, ...patch.user_metadata };
      if (patch.app_metadata) user.app_metadata = { ...user.app_metadata, ...patch.app_metadata };
      if (patch.email) user.email = patch.email;
      if (patch.password) user.user_metadata = user.user_metadata;
      const p = db.profiles.find((x) => x.id === id);
      if (p && patch.user_metadata?.["full_name"])
        p.display_name = patch.user_metadata["full_name"];
      return { data: { user: { ...user } }, error: null };
    },
    deleteUser: async (id: string) => {
      const db = store();
      db.__users = (db.__users ?? []).filter((u) => u.id !== id);
      db.profiles = db.profiles.filter((p) => p.id !== id);
      return { data: { user: null }, error: null };
    },
    createUser: async (attrs: { email?: string; password?: string; user_metadata?: Row }) => {
      const db = store();
      const id = crypto.randomUUID();
      const user = {
        id,
        email: attrs.email ?? null,
        created_at: new Date().toISOString(),
        last_sign_in_at: null,
        user_metadata: attrs.user_metadata ?? {},
      };
      db.__users ??= [];
      db.__users.push(user);
      db.profiles.push({
        id,
        display_name: user.user_metadata["full_name"] ?? attrs.email ?? "User",
        avatar_url: null,
        roblox_username: null,
        plan: "free",
        workspace_limit_override: null,
        created_at: user.created_at,
        updated_at: user.created_at,
      });
      return { data: { user }, error: null };
    },
  },
  getUser: async () => ({
    data: { user: null },
    error: { message: "No Supabase session in local dev mode" },
  }),
};

function mockStorage() {
  return {
    from(bucket: string) {
      return {
        async createSignedUrls(paths: string[]) {
          return {
            data: paths.map((path) => ({
              path,
              signedUrl: path.startsWith("data:")
                ? path
                : `https://placehold.co/480x270/e2eee4/2f6b45?text=${encodeURIComponent(bucket)}`,
            })),
            error: null,
          };
        },
        async createSignedUrl(path: string) {
          return {
            data: {
              signedUrl: path.startsWith("data:")
                ? path
                : `https://placehold.co/480x270/e2eee4/2f6b45?text=${encodeURIComponent(bucket)}`,
            },
            error: null,
          };
        },
        async upload(path: string) {
          return { data: { path }, error: null };
        },
        async remove() {
          return { data: [], error: null };
        },
        getPublicUrl(path: string) {
          return { data: { publicUrl: path } };
        },
      };
    },
  };
}

export type LocalClient = {
  from: (table: string) => LocalQuery;
  rpc: (name: string, args?: Row) => Promise<{ data: any; error: any }>;
  auth: typeof mockAuth;
  storage: ReturnType<typeof mockStorage>;
};

export function localSupabase(): LocalClient {
  return {
    from: (table: string) => new LocalQuery(table),
    rpc: async (name: string, args: Row = {}) => rpc(name, args),
    auth: mockAuth,
    storage: mockStorage(),
  };
}
