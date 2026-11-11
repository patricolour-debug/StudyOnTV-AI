-- Runs only when the Docker volume is initialized for the first time.
-- The integration test suite refuses to run against any database whose name
-- does not end with "_test".
CREATE DATABASE studyontv_test;
