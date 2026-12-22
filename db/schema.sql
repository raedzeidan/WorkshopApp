CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS employees (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 employee_no text UNIQUE NOT NULL CHECK(length(employee_no) BETWEEN 1 AND 32),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 role text NOT NULL CHECK(role IN ('admin','advisor','manager','leader','supervisor','technician','support','quality','washing')),
 brand text NOT NULL CHECK(brand IN ('Audi','Volkswagen','Skoda','Other')),
 pin_hash text NOT NULL,
 active boolean NOT NULL DEFAULT true,
 notifications boolean NOT NULL DEFAULT true,
 preferences jsonb NOT NULL DEFAULT '{}',
 failed_attempts integer NOT NULL DEFAULT 0,
 locked_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
 expires_at timestamptz NOT NULL DEFAULT 'infinity'::timestamptz
);
CREATE TABLE IF NOT EXISTS login_limits (
 key text PRIMARY KEY, attempts integer NOT NULL DEFAULT 0, window_started timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 order_number text NOT NULL UNIQUE CHECK(order_number ~ '^SO[0-9]{6}$'),
 mileage integer NOT NULL CHECK(mileage>=0), make text NOT NULL, model text NOT NULL,
 license text NOT NULL, vin text NOT NULL,
 waiting boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'received' CHECK(status IN ('received','workshop','assigned','in_progress','leader_review','quality','washing','ready','delivered','archived')),
 categories text[] NOT NULL DEFAULT '{}',
 advisor_id uuid NOT NULL REFERENCES employees(id), leader_id uuid REFERENCES employees(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS assignments (
 vehicle_id uuid NOT NULL REFERENCES vehicles(id), employee_id uuid NOT NULL REFERENCES employees(id),
 category text NOT NULL CHECK(category IN ('electrical','mechanical','tires','recall','maintenance','scope')),
 completed_at timestamptz, PRIMARY KEY(vehicle_id,employee_id,category)
);
CREATE TABLE IF NOT EXISTS work_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES vehicles(id),
 description text NOT NULL, assignee_id uuid REFERENCES employees(id), completed_at timestamptz, completed_by uuid REFERENCES employees(id)
);
CREATE TABLE IF NOT EXISTS findings (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES vehicles(id),
 author_id uuid NOT NULL REFERENCES employees(id), note text NOT NULL DEFAULT '',
 kind text NOT NULL CHECK(kind IN ('finding','support')), status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','accepted')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finding_id uuid NOT NULL REFERENCES findings(id),
 mime text NOT NULL, filename text NOT NULL, data text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS vehicle_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, vehicle_id uuid NOT NULL REFERENCES vehicles(id),
 actor_id uuid NOT NULL REFERENCES employees(id), event text NOT NULL, detail text NOT NULL DEFAULT '', occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
 vehicle_id uuid REFERENCES vehicles(id), event text NOT NULL, detail text NOT NULL DEFAULT '',
 read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS appointments (
 day date NOT NULL, brand text NOT NULL CHECK(brand IN ('Audi','Volkswagen','Skoda','Other')),
 count integer NOT NULL CHECK(count BETWEEN 0 AND 1000), updated_by uuid NOT NULL REFERENCES employees(id),
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(day,brand)
);
CREATE INDEX IF NOT EXISTS vehicles_status_idx ON vehicles(status,make);
CREATE INDEX IF NOT EXISTS vehicle_events_vehicle_idx ON vehicle_events(vehicle_id,occurred_at);
CREATE INDEX IF NOT EXISTS notifications_employee_idx ON notifications(employee_id,created_at DESC);
CREATE INDEX IF NOT EXISTS assignments_employee_idx ON assignments(employee_id,vehicle_id);
CREATE INDEX IF NOT EXISTS findings_vehicle_idx ON findings(vehicle_id);
CREATE INDEX IF NOT EXISTS sessions_employee_idx ON sessions(employee_id);
ALTER TABLE findings ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE findings ADD COLUMN IF NOT EXISTS reviewed_by uuid REFERENCES employees(id);
CREATE TABLE IF NOT EXISTS workshop_review_delegation (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 delegate_id uuid REFERENCES employees(id),
 delegated_by uuid REFERENCES employees(id),
 expires_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO workshop_review_delegation(singleton) VALUES(true) ON CONFLICT DO NOTHING;
CREATE INDEX IF NOT EXISTS findings_pending_review_idx ON findings(created_at DESC) WHERE kind='finding' AND reviewed_at IS NULL;
ALTER TABLE assignments ADD COLUMN IF NOT EXISTS withdrawn_at timestamptz;
CREATE TABLE IF NOT EXISTS vehicle_images (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), vehicle_id uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES employees(id), mime text NOT NULL, filename text NOT NULL, data text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vehicle_images_vehicle_idx ON vehicle_images(vehicle_id);
CREATE TABLE IF NOT EXISTS push_subscriptions (
 endpoint text PRIMARY KEY, employee_id uuid NOT NULL REFERENCES employees(id),
 session_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 p256dh text NOT NULL, auth text NOT NULL, lang text NOT NULL DEFAULT 'en', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_employee_idx ON push_subscriptions(employee_id);
