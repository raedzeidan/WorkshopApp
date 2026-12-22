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
