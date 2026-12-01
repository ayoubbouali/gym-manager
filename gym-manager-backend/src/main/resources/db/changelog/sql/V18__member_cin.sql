--liquibase formatted sql

--changeset alisport:V18__member_cin
-- V18 — optional national identity card number (CIN) of a member, unique when filled.

ALTER TABLE members ADD COLUMN cin VARCHAR(20);
