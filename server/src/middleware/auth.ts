import type { NextFunction, Request, Response } from 'express';
import { createUserSupabaseClient } from '../lib/supabase.js';

export interface AuthUser {
  id: string;
  organizationId: string;
  role: 'owner' | 'manager';
  fullName: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      accessToken?: string;
    }
  }
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Missing or invalid authorization token.' },
    });
    return;
  }

  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Missing authorization token.' },
    });
    return;
  }

  try {
    const supabase = createUserSupabaseClient(token);
    const { data: userData, error: authError } = await supabase.auth.getUser(token);

    if (authError || !userData?.user) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Invalid or expired session.' },
      });
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from('users')
      .select('id, organization_id, role, full_name, email, is_active')
      .eq('id', userData.user.id)
      .single();

    if (profileError || !profile || !profile.is_active) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: profileError
            ? `User profile error: ${profileError.message}`
            : 'User account is not active in any organization.',
        },
      });
      return;
    }

    req.accessToken = token;
    req.authUser = {
      id: profile.id,
      organizationId: profile.organization_id,
      role: profile.role as 'owner' | 'manager',
      fullName: profile.full_name,
      email: profile.email,
    };

    next();
  } catch {
    res.status(503).json({
      error: { code: 'AUTH_UNAVAILABLE', message: 'Authentication service is not configured or unavailable.' },
    });
  }
}

export function requireRole(allowed: Array<'owner' | 'manager'>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser || !allowed.includes(req.authUser.role)) {
      res.status(403).json({
        error: { code: 'FORBIDDEN', message: 'You do not have permission to perform this action.' },
      });
      return;
    }
    next();
  };
}
