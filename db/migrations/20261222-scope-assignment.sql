ALTER TABLE assignments DROP CONSTRAINT IF EXISTS assignments_category_check;
ALTER TABLE assignments ADD CONSTRAINT assignments_category_check CHECK(category IN ('electrical','mechanical','tires','recall','maintenance','scope'));
