import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashPassword } from '../utils/password.js';
import { createDatabase, type AppDatabase } from './client.js';
import { runMigrations } from './migrate.js';

export async function seedDatabase(db: AppDatabase): Promise<void> {
  // 1. Seed Roles
  const roles = [
    { code: 'STUDENT', name: 'Student', interface_target: 'STUDENT_STAFF' },
    {
      code: 'TEACHING_STAFF',
      name: 'Teaching Staff',
      interface_target: 'STUDENT_STAFF',
    },
    {
      code: 'NON_TEACHING_STAFF',
      name: 'Non-Teaching Staff',
      interface_target: 'STUDENT_STAFF',
    },
    { code: 'ADMIN', name: 'Lost & Found Administrator', interface_target: 'ADMIN' },
    {
      code: 'SYSTEM_OWNER',
      name: 'System Owner',
      interface_target: 'ADMIN',
    },
  ];

  for (const r of roles) {
    await db.query(
      `INSERT INTO roles (code, name, interface_target)
       VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, interface_target = EXCLUDED.interface_target`,
      [r.code, r.name, r.interface_target]
    );
  }

  // 2. Seed Permissions
  const permissions = [
    ['REPORT_LOST', 'Submit and manage own lost reports'],
    ['REPORT_FOUND', 'Submit and manage own pre-receipt found reports'],
    ['BROWSE_PUBLIC_ITEMS', 'Browse public-safe found and lost records'],
    ['SUBMIT_CLAIM', 'Submit ownership claims on eligible items'],
    ['ADMIN_CONFIRM_RECEIPT', 'Confirm physical receipt into BIET Lost & Found custody'],
    ['ADMIN_REGISTER_MANUAL', 'Register walk-in physical items manually'],
    ['ADMIN_MANAGE_INVENTORY', 'Move storage locations and manage physical inventory'],
    ['ADMIN_REVIEW_CLAIMS', 'Review claims, private clues, evidence, and message claimants'],
    ['ADMIN_CONFIRM_HANDOVER', 'Perform in-person verification and confirm physical return'],
    ['ADMIN_VIEW_AUDIT_LOGS', 'View append-only administrator activity logs'],
    ['ADMIN_MANAGE_SETTINGS', 'Manage categories, campus locations, storage bins, and reminders'],
    ['SYSTEM_OWNER_MANAGE_ADMINS', 'Authorise or revoke ADMIN accounts'],
  ] as const;

  for (const [code, description] of permissions) {
    await db.query(
      `INSERT INTO permissions (code, description)
       VALUES ($1, $2)
       ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description`,
      [code, description]
    );
  }

  const rolePermissionMap: Record<string, string[]> = {
    STUDENT: ['REPORT_LOST', 'REPORT_FOUND', 'BROWSE_PUBLIC_ITEMS', 'SUBMIT_CLAIM'],
    TEACHING_STAFF: ['REPORT_LOST', 'REPORT_FOUND', 'BROWSE_PUBLIC_ITEMS', 'SUBMIT_CLAIM'],
    NON_TEACHING_STAFF: ['REPORT_LOST', 'REPORT_FOUND', 'BROWSE_PUBLIC_ITEMS', 'SUBMIT_CLAIM'],
    ADMIN: [
      'REPORT_LOST',
      'REPORT_FOUND',
      'BROWSE_PUBLIC_ITEMS',
      'SUBMIT_CLAIM',
      'ADMIN_CONFIRM_RECEIPT',
      'ADMIN_REGISTER_MANUAL',
      'ADMIN_MANAGE_INVENTORY',
      'ADMIN_REVIEW_CLAIMS',
      'ADMIN_CONFIRM_HANDOVER',
      'ADMIN_VIEW_AUDIT_LOGS',
      'ADMIN_MANAGE_SETTINGS',
    ],
    SYSTEM_OWNER: [
      'REPORT_LOST',
      'REPORT_FOUND',
      'BROWSE_PUBLIC_ITEMS',
      'SUBMIT_CLAIM',
      'ADMIN_CONFIRM_RECEIPT',
      'ADMIN_REGISTER_MANUAL',
      'ADMIN_MANAGE_INVENTORY',
      'ADMIN_REVIEW_CLAIMS',
      'ADMIN_CONFIRM_HANDOVER',
      'ADMIN_VIEW_AUDIT_LOGS',
      'ADMIN_MANAGE_SETTINGS',
      'SYSTEM_OWNER_MANAGE_ADMINS',
    ],
  };

  for (const [roleCode, permCodes] of Object.entries(rolePermissionMap)) {
    for (const permCode of permCodes) {
      await db.query(
        `INSERT INTO role_permissions (role_id, permission_id)
         SELECT r.id, p.id FROM roles r, permissions p
         WHERE r.code = $1 AND p.code = $2
         ON CONFLICT DO NOTHING`,
        [roleCode, permCode]
      );
    }
  }

  // 3. Seed BIET Categories
  const categories = [
    'Electronics & Calculators',
    'ID Cards & Documents',
    'Books & Lab Manuals',
    'Keys & Access Cards',
    'Bags & Wallets',
    'Water Bottles & Accessories',
    'Other Personal Items',
  ];
  for (const name of categories) {
    await db.query(
      `INSERT INTO categories (name, is_active) VALUES ($1, TRUE) ON CONFLICT (name) DO NOTHING`,
      [name]
    );
  }

  // 4. Seed BIET Campus Locations
  const campusLocations = [
    ['Main Block Lobby', 'Academic Block A'],
    ['CSE Department Corridor (2nd Floor)', 'CS & IS Block'],
    ['Central Library Reading Hall', 'Library Building'],
    ['BIET Auditorium & Seminar Hall', 'Cultural Complex'],
    ['Campus Canteen & Food Court', 'Student Amenities'],
    ['Mechanical Workshop Bay', 'Engineering Workshop'],
    ['Sports Complex & Grounds', 'Outdoor Campus'],
    ['Boys & Girls Hostel Gate', 'Residential Zone'],
    ['Admin Block / Principal Office Reception', 'Administrative Block'],
  ];
  for (const [name, buildingZone] of campusLocations) {
    await db.query(
      `INSERT INTO campus_locations (name, building_zone, is_active)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (name) DO NOTHING`,
      [name, buildingZone]
    );
  }

  // 5. Seed BIET Admin Office Storage Locations
  const storageLocations = [
    ['CAB-A1', 'Admin Office Cabinet A - Shelf 1 (Electronics & High-Value)'],
    ['CAB-A2', 'Admin Office Cabinet A - Shelf 2 (ID Cards, Keys & Wallets)'],
    ['RACK-B1', 'Admin Office Rack B - Shelf 1 (Books, Files & Lab Records)'],
    ['RACK-B2', 'Admin Office Rack B - Shelf 2 (Bags, Bottles & Accessories)'],
    ['SAFE-V1', 'Locked Security Vault 1 (Cash, Jewellery & Sensitive Docs)'],
  ];
  for (const [code, description] of storageLocations) {
    await db.query(
      `INSERT INTO storage_locations (code, description, is_active)
       VALUES ($1, $2, TRUE)
       ON CONFLICT (code) DO NOTHING`,
      [code, description]
    );
  }

  // 6. Seed Default Users (Student, Teaching Staff, Non-Teaching Staff, Admin, System Owner)
  const existingUsersRes = await db.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM users'
  );
  if (Number(existingUsersRes.rows[0]?.count ?? 0) === 0) {
    const studentHash = await hashPassword('Biet@2026!');
    const adminHash = await hashPassword('Admin@2026!');
    const ownerHash = await hashPassword('Owner@2026!');

    const seedUsers = [
      {
        institutionalId: '4BD22CS001',
        fullName: 'Aarav Kulkarni',
        email: 'aarav.4bd22cs001@bietdvg.edu',
        phone: '+91-9845001101',
        department: 'Computer Science & Engineering',
        roleCode: 'STUDENT',
        passwordHash: studentHash,
      },
      {
        institutionalId: '4BD22EC042',
        fullName: 'Meghana Patil',
        email: 'meghana.4bd22ec042@bietdvg.edu',
        phone: '+91-9845001102',
        department: 'Electronics & Communication',
        roleCode: 'STUDENT',
        passwordHash: studentHash,
      },
      {
        institutionalId: 'BIET-FAC-101',
        fullName: 'Dr. Ramesh Babu',
        email: 'ramesh.babu@bietdvg.edu',
        phone: '+91-9845002201',
        department: 'Information Science & Engineering',
        roleCode: 'TEACHING_STAFF',
        passwordHash: studentHash,
      },
      {
        institutionalId: 'BIET-STF-201',
        fullName: 'Suresh Gowda',
        email: 'suresh.gowda@bietdvg.edu',
        phone: '+91-9845003301',
        department: 'Central Library & Maintenance',
        roleCode: 'NON_TEACHING_STAFF',
        passwordHash: studentHash,
      },
      {
        institutionalId: 'BIET-ADM-001',
        fullName: 'Kavitha Deshpande',
        email: 'lostfound.admin@bietdvg.edu',
        phone: '+91-8192-221461',
        department: 'BIET Administrative Office',
        roleCode: 'ADMIN',
        passwordHash: adminHash,
      },
      {
        institutionalId: 'BIET-OWN-001',
        fullName: 'Prof. Mahesh Kumar',
        email: 'sysowner@bietdvg.edu',
        phone: '+91-8192-221460',
        department: 'BIET Campus Systems & Administration',
        roleCode: 'SYSTEM_OWNER',
        passwordHash: ownerHash,
      },
    ];

    for (const u of seedUsers) {
      await db.query(
        `INSERT INTO users (institutional_id, full_name, email, phone, department, role_id, password_hash, status)
         SELECT $1, $2, $3, $4, $5, r.id, $6, 'ACTIVE'
         FROM roles r WHERE r.code = $7
         ON CONFLICT (institutional_id) DO NOTHING`,
        [
          u.institutionalId,
          u.fullName,
          u.email,
          u.phone,
          u.department,
          u.passwordHash,
          u.roleCode,
        ]
      );
    }
  }

  // 7. Seed Default Reminder Configurations
  const existingReminders = await db.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM reminder_configurations'
  );
  if (Number(existingReminders.rows[0]?.count ?? 0) === 0) {
    const ownerRes = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE institutional_id = 'BIET-OWN-001' LIMIT 1`
    );
    const ownerId = ownerRes.rows[0]?.id ?? null;

    const reminders = [
      ['14-Day Unclaimed Follow-up', 14],
      ['30-Day Admin Escalation Notice', 30],
      ['90-Day Extended Retention Review', 90],
    ] as const;

    for (const [name, days] of reminders) {
      await db.query(
        `INSERT INTO reminder_configurations (name, days_unclaimed, is_active, updated_by)
         VALUES ($1, $2, TRUE, $3)`,
        [name, days, ownerId]
      );
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const db = await createDatabase();
  try {
    await runMigrations(db);
    await seedDatabase(db);
    console.log('Seed completed successfully.');
  } finally {
    await db.close();
  }
}
