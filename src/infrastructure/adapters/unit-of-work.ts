import { sql } from "drizzle-orm";
import type { TxRepositories, UnitOfWork } from "@/application/ports/repositories";
import type { CadenceDb, DrizzleDb } from "../db/client";
import { createPostgresRepositories } from "../repositories/postgres-repositories";

function bindReposToTx(db: CadenceDb, tx: DrizzleDb): TxRepositories {
  const raw = createPostgresRepositories(db);
  return {
    telemetry: {
      appendEvent: (userId, input) => raw.telemetry.appendEvent(userId, input, tx),
      listEvents: (userId) => raw.telemetry.listEvents(userId, tx),
      listRecentEvents: (userId, limit) => raw.telemetry.listRecentEvents(userId, limit, tx),
      listRecentEventsOfTypes: (userId, eventTypes, limit) =>
        raw.telemetry.listRecentEventsOfTypes(userId, eventTypes, limit, tx),
      listEventsByType: (userId, eventType) =>
        raw.telemetry.listEventsByType(userId, eventType, tx),
      getEventByClientId: (userId, clientEventId) =>
        raw.telemetry.getEventByClientId(userId, clientEventId, tx),
    },
    skills: {
      getAllSkills: (userId) => raw.skills.getAllSkills(userId, tx),
      upsertSkills: (userId, skills) => raw.skills.upsertSkills(userId, skills, tx),
      replaceAllSkills: (userId, skills) => raw.skills.replaceAllSkills(userId, skills, tx),
    },
    items: {
      getAllCards: (userId) => raw.items.getAllCards(userId, tx),
      upsertCards: (userId, cards) => raw.items.upsertCards(userId, cards, tx),
      replaceAllCards: (userId, cards) => raw.items.replaceAllCards(userId, cards, tx),
    },
    plans: {
      getPlanDay: (userId, localDate) => raw.plans.getPlanDay(userId, localDate, tx),
      listPlanDays: (userId, latest) => raw.plans.listPlanDays(userId, tx, latest),
      upsertPlanDay: (userId, plan) => raw.plans.upsertPlanDay(userId, plan, tx),
      replaceAllPlanDays: (userId, plans) => raw.plans.replaceAllPlanDays(userId, plans, tx),
    },
    snapshot: {
      getSnapshot: (userId) => raw.snapshot.getSnapshot(userId, tx),
      upsertSnapshot: (userId, snapshot) => raw.snapshot.upsertSnapshot(userId, snapshot, tx),
    },
    decisions: {
      appendDecisions: (userId, decisions) => raw.decisions.appendDecisions(userId, decisions, tx),
      listDecisions: (userId, limit) => raw.decisions.listDecisions(userId, limit, tx),
      replaceAllDecisions: (userId, decisions) =>
        raw.decisions.replaceAllDecisions(userId, decisions, tx),
    },
    bridge: {
      listRequests: (userId) => raw.bridge.listRequests(userId, tx),
      getRequest: (userId, promptId) => raw.bridge.getRequest(userId, promptId, tx),
      upsertRequest: (userId, request) => raw.bridge.upsertRequest(userId, request, tx),
    },
    userContent: {
      listNodes: (userId) => raw.userContent.listNodes(userId, tx),
      listEdges: (userId) => raw.userContent.listEdges(userId, tx),
      listItems: (userId) => raw.userContent.listItems(userId, tx),
      listCards: (userId) => raw.userContent.listCards(userId, tx),
      importBundle: (userId, bundle, nowMs) =>
        raw.userContent.importBundle(userId, bundle, nowMs, tx),
      flagItem: (userId, itemId, reason, nowMs) =>
        raw.userContent.flagItem(userId, itemId, reason, nowMs, tx),
      listFlaggedItems: (userId) => raw.userContent.listFlaggedItems(userId, tx),
    },
    timer: {
      getSession: (userId, sessionId) => raw.timer.getSession(userId, sessionId, tx),
      listActiveSessions: (userId) => raw.timer.listActiveSessions(userId, tx),
      listSessionsByItem: (userId, itemId) => raw.timer.listSessionsByItem(userId, itemId, tx),
      upsertSession: (userId, session) => raw.timer.upsertSession(userId, session, tx),
    },
    userData: {
      getProfile: (userId) => raw.userData.getProfile(userId, tx),
      updateSettings: (userId, patch, nowMs) =>
        raw.userData.updateSettings(userId, patch, nowMs, tx),
      exportAllUserData: (userId, nowMs) => raw.userData.exportAllUserData(userId, nowMs, tx),
      deleteAccount: (userId) => raw.userData.deleteAccount(userId, tx),
    },
  };
}

export function createPostgresUnitOfWork(db: CadenceDb): UnitOfWork {
  return {
    withTransaction<T>(
      fn: (repos: TxRepositories) => Promise<T>,
      options?: { lockUserId?: string },
    ): Promise<T> {
      return db.withTransaction(async (tx) => {
        if (options?.lockUserId) {
          await tx.execute(sql`SELECT id FROM users WHERE id = ${options.lockUserId} FOR UPDATE`);
        }
        return fn(bindReposToTx(db, tx));
      });
    },
  };
}
