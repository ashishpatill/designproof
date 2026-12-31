import { canonicalSha256 } from "@designproof/receipt";
import { RbacPolicy, type RbacPermission, type RbacPolicy as Policy, type RbacRoleName } from "@designproof/schema";

/**
 * SSO/RBAC policy config (default deny). Roles map to explicit permissions;
 * only `owner` is required to retain member/policy management. SSO config
 * references a secret by env VAR NAME only — never inline secret material.
 */

export const DEFAULT_ROLE_PERMISSIONS: Record<RbacRoleName, RbacPermission[]> = {
  owner: [
    "memory.read",
    "memory.write",
    "memory.sync",
    "audit.read",
    "audit.export",
    "policy.read",
    "policy.write",
    "metering.read",
    "members.manage",
    "tokens.manage",
  ],
  admin: [
    "memory.read",
    "memory.write",
    "memory.sync",
    "audit.read",
    "audit.export",
    "policy.read",
    "metering.read",
    "members.manage",
    "tokens.manage",
  ],
  maintainer: ["memory.read", "memory.write", "memory.sync", "audit.read", "policy.read"],
  member: ["memory.read", "memory.write", "memory.sync"],
  viewer: ["memory.read"],
};

export function parseRbacPolicy(input: unknown): Policy {
  return RbacPolicy.parse(input);
}

export function defaultRbacPolicy(orgId: string): Policy {
  return RbacPolicy.parse({
    schemaVersion: 1,
    orgId,
    sso: { provider: "none", issuer: null, allowedDomains: [], enforceSso: false, secretEnv: null },
    roles: DEFAULT_ROLE_PERMISSIONS,
    members: [],
    defaultDeny: true,
  });
}

export interface PermissionDecision {
  allowed: boolean;
  subject: string;
  role: string | null;
  permission: string;
  reason: string;
}

export function evaluatePermission(policyInput: unknown, subject: string, permission: string): PermissionDecision {
  const policy = parseRbacPolicy(policyInput);
  const member = policy.members.find((candidate) => candidate.subject === subject);
  if (!member) {
    return { allowed: false, subject, role: null, permission, reason: "unknown-member-default-deny" };
  }
  const rolePerms = policy.roles[member.role] ?? [];
  const allowed = rolePerms.includes(permission as RbacPermission);
  return {
    allowed,
    subject,
    role: member.role,
    permission,
    reason: allowed ? "role-grants-permission" : `role-${member.role}-lacks-permission`,
  };
}

export interface SsoIdentity {
  email: string;
  subject: string;
  provider: "oidc" | "saml" | "local";
}

export interface SsoDecision {
  ok: boolean;
  reason: string;
  domain: string | null;
}

export function validateSsoIdentity(policyInput: unknown, identity: SsoIdentity): SsoDecision {
  const policy = parseRbacPolicy(policyInput);
  if (policy.sso.provider === "none") {
    if (identity.provider !== "local") {
      return { ok: false, reason: "sso-not-configured", domain: null };
    }
    return { ok: true, reason: "local-policy-only", domain: null };
  }
  if (identity.provider === "local") {
    return { ok: false, reason: "sso-required", domain: null };
  }
  if (identity.provider !== policy.sso.provider) {
    return { ok: false, reason: "provider-mismatch", domain: null };
  }
  const at = identity.email.lastIndexOf("@");
  const domain = at >= 0 ? identity.email.slice(at + 1).toLowerCase() : "";
  if (!domain || !policy.sso.allowedDomains.map((entry) => entry.toLowerCase()).includes(domain)) {
    return { ok: false, reason: "email-domain-not-allowed", domain: domain || null };
  }
  return { ok: true, reason: "domain-allowed", domain };
}

export function canonicalPolicyHash(policyInput: unknown): string {
  return canonicalSha256(parseRbacPolicy(policyInput));
}
