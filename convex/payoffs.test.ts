/// <reference types="vite/client" />

import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import type { Id } from "./_generated/dataModel";
import { calculateDatedPayoff } from "./lib/payoffCalculations";

const modules = import.meta.glob("./**/*.ts");

const baseLoan = {
  loanAmount: 100_000,
  drawFundsTotal: undefined,
  drawFundsUsed: undefined,
  interestRate: 12,
  closeDate: "01/01/2026",
};

const billedThroughNovemberLoan = {
  loanAmount: 216_000,
  drawFundsTotal: 44_000,
  drawFundsUsed: 44_000,
  interestRate: 13,
  closeDate: "08/28/2026",
};

const billedThroughNovemberDraws = [
  { amountRequested: 25_000, status: "approved" as const, wireDate: "10/08/2026" },
  { amountRequested: 19_000, status: "approved" as const, wireDate: "11/17/2026" },
];

const billedThroughNovemberCharges = [
  {
    type: "prepaid_interest" as const,
    amount: 301.92,
    principalBasis: 216_000,
    interestRate: 13,
    periodStart: "08/28/2026",
    periodEnd: "08/31/2026",
    dueDate: "08/28/2026",
    status: "paid" as const,
  },
  {
    _id: "september" as Id<"loanCharges">,
    type: "monthly_interest" as const,
    amount: 2_340,
    principalBasis: 216_000,
    interestRate: 13,
    periodStart: "09/01/2026",
    periodEnd: "09/30/2026",
    dueDate: "10/01/2026",
    status: "paid" as const,
  },
  {
    type: "monthly_interest" as const,
    amount: 1_863.33,
    principalBasis: 172_000,
    interestRate: 13,
    periodStart: "10/01/2026",
    periodEnd: "10/31/2026",
    dueDate: "11/01/2026",
    status: "waived" as const,
  },
  {
    type: "draw_proration" as const,
    amount: 209.76,
    principalBasis: 25_000,
    interestRate: 13,
    periodStart: "10/08/2026",
    periodEnd: "10/31/2026",
    dueDate: "11/01/2026",
    status: "waived" as const,
  },
  {
    type: "monthly_interest" as const,
    amount: 2_134.17,
    principalBasis: 197_000,
    interestRate: 13,
    periodStart: "11/01/2026",
    periodEnd: "11/30/2026",
    dueDate: "12/01/2026",
    status: "paid" as const,
  },
  {
    type: "draw_proration" as const,
    amount: 96.04,
    principalBasis: 19_000,
    interestRate: 13,
    periodStart: "11/17/2026",
    periodEnd: "11/30/2026",
    dueDate: "12/01/2026",
    status: "paid" as const,
  },
];

const billedThroughNovemberPayments = [
  {
    amount: 2_340,
    paymentDate: "10/01/2026",
    dueDate: "10/01/2026",
    status: "on_time" as const,
    chargeId: "september" as Id<"loanCharges">,
  },
  { amount: 1_657.5, paymentDate: "11/02/2026", dueDate: "11/01/2026", status: "on_time" as const },
  { amount: 2_230.21, paymentDate: "12/01/2026", dueDate: "12/01/2026", status: "on_time" as const },
];

function billedThroughNovemberPayoff(goodThroughDate: string) {
  return calculateDatedPayoff({
    loan: billedThroughNovemberLoan,
    draws: billedThroughNovemberDraws,
    payments: billedThroughNovemberPayments,
    charges: billedThroughNovemberCharges,
    goodThroughDate,
  });
}

describe("per diem after the last billed interest period", () => {
  test("adds $78 a day for each day after 11/30 through the good-through date", () => {
    expect(billedThroughNovemberPayoff("12/07/2026")).toMatchObject({
      principal: 216_000,
      perDiemInterest: 78,
      unpaidInterest: 546,
      totalPayoff: 216_546,
    });
    expect(billedThroughNovemberPayoff("12/08/2026").unpaidInterest).toBe(624);
    expect(billedThroughNovemberPayoff("12/09/2026").unpaidInterest).toBe(702);
    expect(billedThroughNovemberPayoff("12/01/2026").unpaidInterest).toBe(78);
  });

  test("adds nothing on or before the billed-through date", () => {
    expect(billedThroughNovemberPayoff("11/30/2026").unpaidInterest).toBe(0);
    expect(billedThroughNovemberPayoff("11/20/2026").unpaidInterest).toBe(0);
  });

  test("unpaid interest never decreases as the good-through date moves later", () => {
    let previous = -1;
    for (let day = 0; day < 120; day += 1) {
      const date = new Date(Date.UTC(2026, 8, 1 + day));
      const goodThrough = `${String(date.getUTCMonth() + 1).padStart(2, "0")}/${String(date.getUTCDate()).padStart(2, "0")}/${date.getUTCFullYear()}`;
      const { unpaidInterest } = billedThroughNovemberPayoff(goodThrough);
      expect(unpaidInterest, goodThrough).toBeGreaterThanOrEqual(previous);
      expect(unpaidInterest, goodThrough).toBeGreaterThanOrEqual(0);
      previous = unpaidInterest;
    }
  });

  test("a billed period still in progress owes per diem only through the good-through date", () => {
    const december = {
      type: "monthly_interest" as const,
      amount: 2_340,
      principalBasis: 216_000,
      interestRate: 13,
      periodStart: "12/01/2026",
      periodEnd: "12/31/2026",
      dueDate: "01/01/2027",
      status: "scheduled" as const,
    };
    const payoff = (goodThroughDate: string, paidTowardDecember = 0) =>
      calculateDatedPayoff({
        loan: billedThroughNovemberLoan,
        draws: billedThroughNovemberDraws,
        payments: [
          ...billedThroughNovemberPayments,
          ...(paidTowardDecember > 0
            ? [
                {
                  amount: paidTowardDecember,
                  paymentDate: "12/05/2026",
                  dueDate: "01/01/2027",
                  status: "partial" as const,
                },
              ]
            : []),
        ],
        charges: [...billedThroughNovemberCharges, december],
        goodThroughDate,
      });

    expect(payoff("12/07/2026")).toMatchObject({
      interestBilledThrough: "12/31/2026",
      billedInterestDue: 546,
      unbilledInterest: 0,
      unpaidInterest: 546,
    });
    expect(payoff("12/07/2026", 300).unpaidInterest).toBe(246);
    expect(payoff("12/31/2026").unpaidInterest).toBe(2_340);
    expect(payoff("01/01/2027").unpaidInterest).toBe(2_418);
  });

  test("gives the same answer in every process time zone", () => {
    const originalTimeZone = process.env.TZ;
    const offsets = new Set<number>();
    try {
      for (const timeZone of ["UTC", "America/New_York", "Asia/Bangkok", "Pacific/Kiritimati"]) {
        process.env.TZ = timeZone;
        offsets.add(new Date(2026, 11, 7).getTimezoneOffset());
        expect(billedThroughNovemberPayoff("12/07/2026"), timeZone).toMatchObject({
          interestBilledThrough: "11/30/2026",
          unpaidInterest: 546,
        });
        expect(billedThroughNovemberPayoff("11/01/2026").unpaidInterest, timeZone).toBe(0);
        expect(billedThroughNovemberPayoff("03/08/2027").unpaidInterest, timeZone).toBe(7_644);
      }
    } finally {
      if (originalTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimeZone;
    }
    expect(offsets.size, "time zone changes take effect").toBe(4);
  });
});

type PayoffChargeInput = Parameters<typeof calculateDatedPayoff>[0]["charges"][number];

function charge(
  fields: Omit<PayoffChargeInput, "principalBasis" | "interestRate"> &
    Partial<Pick<PayoffChargeInput, "principalBasis" | "interestRate">>
) {
  return { principalBasis: 100_000, interestRate: 12, ...fields };
}

const paidJanuaryClosingInterest = charge({
  amount: 1_000,
  type: "prepaid_interest",
  periodStart: "01/01/2026",
  periodEnd: "01/31/2026",
  dueDate: "01/01/2026",
  status: "paid",
});

describe("dated payoff calculation", () => {
  test("settled charges owe nothing and days after the last billed period accrue per diem", () => {
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [
        {
          amount: 1_000,
          paymentDate: "03/01/2026",
          dueDate: "03/01/2026",
          status: "on_time",
        },
      ],
      charges: [
        paidJanuaryClosingInterest,
        charge({
          amount: 1_000,
          type: "monthly_interest",
          periodStart: "02/01/2026",
          periodEnd: "02/28/2026",
          dueDate: "03/01/2026",
          status: "paid",
        }),
      ],
      goodThroughDate: "04/01/2026",
    });

    expect(payoff).toEqual({
      principal: 100_000,
      interestBilledThrough: "02/28/2026",
      billedInterestDue: 0,
      unbilledInterest: 1_066.67,
      interestCredits: 0,
      unpaidInterest: 1_066.67,
      totalPayoff: 101_066.67,
      perDiemInterest: 33.33,
    });
  });

  test("without charges, accrues actual days from closing at each funded balance", () => {
    const payoff = calculateDatedPayoff({
      loan: {
        ...baseLoan,
        loanAmount: 150_000,
        drawFundsTotal: 50_000,
        drawFundsUsed: 50_000,
      },
      draws: [
        {
          amountRequested: 50_000,
          status: "approved",
          wireDate: "02/01/2026",
        },
      ],
      payments: [],
      charges: [],
      goodThroughDate: "03/01/2026",
    });

    expect(payoff).toMatchObject({
      principal: 150_000,
      interestBilledThrough: null,
      unbilledInterest: 2_483.33,
      unpaidInterest: 2_483.33,
      totalPayoff: 152_483.33,
      perDiemInterest: 50,
    });
  });

  test("without charges, nets recorded payments against accrued interest", () => {
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [
        {
          amount: 1_000,
          paymentDate: "01/30/2026",
          dueDate: "02/01/2026",
          status: "on_time",
        },
      ],
      charges: [],
      goodThroughDate: "01/31/2026",
    });

    expect(payoff).toMatchObject({
      unbilledInterest: 1_033.33,
      interestCredits: 1_000,
      unpaidInterest: 33.33,
    });
  });

  test("a draw funded after the billed-through date accrues from its wire date", () => {
    const payoff = calculateDatedPayoff({
      loan: {
        ...baseLoan,
        loanAmount: 150_000,
        drawFundsTotal: 50_000,
        drawFundsUsed: 50_000,
      },
      draws: [
        {
          amountRequested: 50_000,
          status: "approved",
          wireDate: "02/10/2026",
        },
      ],
      payments: [],
      charges: [paidJanuaryClosingInterest],
      goodThroughDate: "02/15/2026",
    });

    expect(payoff).toMatchObject({
      principal: 150_000,
      unbilledInterest: 600,
      unpaidInterest: 600,
      perDiemInterest: 50,
    });
  });

  test("paid closing interest covers its month even when payoff is before month end", () => {
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [],
      charges: [paidJanuaryClosingInterest],
      goodThroughDate: "01/15/2026",
    });

    expect(payoff).toMatchObject({
      interestBilledThrough: "01/31/2026",
      billedInterestDue: 0,
      unbilledInterest: 0,
      unpaidInterest: 0,
      totalPayoff: 100_000,
    });
  });

  test("excludes missed payments and credits payments that match no charge", () => {
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [
        {
          amount: 1_000,
          paymentDate: "02/01/2026",
          dueDate: "02/01/2026",
          status: "partial",
        },
        {
          amount: 1_000,
          paymentDate: "03/01/2026",
          dueDate: "03/01/2026",
          status: "missed",
        },
      ],
      charges: [
        paidJanuaryClosingInterest,
        charge({
          amount: 1_000,
          type: "monthly_interest",
          periodStart: "02/01/2026",
          periodEnd: "02/28/2026",
          dueDate: "03/01/2026",
          status: "waived",
        }),
      ],
      goodThroughDate: "04/01/2026",
    });

    expect(payoff).toMatchObject({
      billedInterestDue: 0,
      unbilledInterest: 1_066.67,
      interestCredits: 1_000,
      unpaidInterest: 66.67,
    });
  });

  test("a waived short-paid charge owes nothing and leaves no credit for later days", () => {
    const chargeId = "charge-jan" as Id<"loanCharges">;
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [
        {
          amount: 957.17,
          paymentDate: "02/01/2026",
          dueDate: "02/01/2026",
          status: "partial",
          chargeId,
        },
      ],
      charges: [
        charge({
          _id: chargeId,
          amount: 1_000,
          type: "monthly_interest",
          periodStart: "01/01/2026",
          periodEnd: "01/31/2026",
          dueDate: "02/01/2026",
          status: "waived",
        }),
      ],
      goodThroughDate: "02/01/2026",
    });

    expect(payoff).toMatchObject({
      billedInterestDue: 0,
      interestCredits: 0,
      unpaidInterest: 33.33,
    });
  });

  test("unlinked payments cover owed charges before a same-day waiver", () => {
    const payoff = calculateDatedPayoff({
      loan: baseLoan,
      draws: [],
      payments: [
        {
          amount: 900,
          paymentDate: "03/01/2026",
          dueDate: "03/01/2026",
          status: "partial",
        },
      ],
      charges: [
        charge({
          amount: 1_000,
          type: "monthly_interest",
          periodStart: "02/01/2026",
          periodEnd: "02/28/2026",
          dueDate: "03/01/2026",
          status: "scheduled",
        }),
        charge({
          amount: 500,
          type: "draw_proration",
          principalBasis: 50_000,
          periodStart: "02/10/2026",
          periodEnd: "02/28/2026",
          dueDate: "03/01/2026",
          status: "waived",
        }),
      ],
      goodThroughDate: "02/28/2026",
    });

    expect(payoff).toMatchObject({
      billedInterestDue: 100,
      unbilledInterest: 0,
      unpaidInterest: 100,
    });
  });

  test("a payment linked to one same-day charge also pays the rest of its group", () => {
    const monthlyChargeId = "charge-monthly" as Id<"loanCharges">;
    const payoffAfterPaying = (amount: number) =>
      calculateDatedPayoff({
        loan: baseLoan,
        draws: [],
        payments: [
          {
            amount,
            paymentDate: "03/01/2026",
            dueDate: "03/01/2026",
            status: "on_time",
            chargeId: monthlyChargeId,
          },
        ],
        charges: [
          charge({
            _id: monthlyChargeId,
            amount: 1_000,
            type: "monthly_interest",
            periodStart: "02/01/2026",
            periodEnd: "02/28/2026",
            dueDate: "03/01/2026",
            status: "scheduled",
          }),
          charge({
            _id: "charge-draw" as Id<"loanCharges">,
            amount: 50,
            type: "draw_proration",
            principalBasis: 5_000,
            periodStart: "02/10/2026",
            periodEnd: "02/28/2026",
            dueDate: "03/01/2026",
            status: "scheduled",
          }),
        ],
        goodThroughDate: "02/28/2026",
      });

    expect(payoffAfterPaying(1_000).unpaidInterest).toBe(50);
    expect(payoffAfterPaying(1_050)).toMatchObject({
      unpaidInterest: 0,
      interestCredits: 0,
    });
  });

  test("refuses a payoff when funded draw records disagree with the saved balance", () => {
    expect(() =>
      calculateDatedPayoff({
        loan: { ...baseLoan, drawFundsTotal: 25_000, drawFundsUsed: 10_000 },
        draws: [],
        payments: [],
        charges: [],
        goodThroughDate: "02/01/2026",
      })
    ).toThrow("Funding history needs reconciliation");
  });
});

describe("payoff statement access", () => {
  test("returns the same statement to an admin and the owning borrower", async () => {
    const t = convexTest(schema, modules);
    const fixture = await t.run(async (ctx) => {
      const adminUserId = await ctx.db.insert("users", {
        email: "payoff-admin@example.com",
      });
      const adminId = await ctx.db.insert("userProfiles", {
        authUserId: adminUserId,
        role: "admin",
        displayName: "Payoff Admin",
        email: "payoff-admin@example.com",
        isActive: true,
      });
      const borrowerUserId = await ctx.db.insert("users", {
        email: "payoff-borrower@example.com",
      });
      const borrowerId = await ctx.db.insert("userProfiles", {
        authUserId: borrowerUserId,
        role: "borrower",
        displayName: "Payoff Borrower",
        email: "payoff-borrower@example.com",
        isActive: true,
      });
      const otherUserId = await ctx.db.insert("users", {
        email: "other-borrower@example.com",
      });
      await ctx.db.insert("userProfiles", {
        authUserId: otherUserId,
        role: "borrower",
        displayName: "Other Borrower",
        email: "other-borrower@example.com",
        isActive: true,
      });
      const investorUserId = await ctx.db.insert("users", {
        email: "payoff-investor@example.com",
      });
      await ctx.db.insert("userProfiles", {
        authUserId: investorUserId,
        role: "investor",
        displayName: "Payoff Investor",
        email: "payoff-investor@example.com",
        isActive: true,
      });
      const loanId = await ctx.db.insert("loans", {
        borrowerId,
        borrowerName: "Payoff Borrower",
        entityName: "Payoff Holdings LLC",
        propertyAddress: "524 E. Oak St., Juneau, WI 53039",
        purchasePrice: 100_000,
        loanAmount: 100_000,
        closeDate: "01/01/2020",
        maturityDate: "12/31/2099",
        terms: "Test terms",
        interestRate: 12,
        monthlyPayment: 1_000,
        pointsEarned: 3_000,
        status: "funded",
        createdBy: adminId,
      });
      return {
        adminUserId,
        borrowerUserId,
        otherUserId,
        investorUserId,
        loanId,
      };
    });

    const args = {
      loanId: fixture.loanId,
      goodThroughDate: "12/31/2099",
    };
    const adminStatement = await t
      .withIdentity({ subject: fixture.adminUserId })
      .query(api.payoffs.getPayoffStatement, args);
    const borrowerStatement = await t
      .withIdentity({ subject: fixture.borrowerUserId })
      .query(api.payoffs.getPayoffStatement, args);
    const adminReadiness = await t
      .withIdentity({ subject: fixture.adminUserId })
      .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId });
    const borrowerReadiness = await t
      .withIdentity({ subject: fixture.borrowerUserId })
      .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId });

    expect(borrowerStatement).toEqual(adminStatement);
    expect(adminReadiness).toEqual(borrowerReadiness);
    expect(adminReadiness).toMatchObject({
      state: "ready",
      maxGoodThroughDate: "12/31/2099",
      statement: {
        borrowerName: "Payoff Holdings LLC",
        principal: 100_000,
        perDiemInterest: 33.33,
      },
    });
    expect(adminStatement).toMatchObject({
      borrowerName: "Payoff Holdings LLC",
      propertyAddress: "524 E. Oak St., Juneau, WI 53039",
      principal: 100_000,
      perDiemInterest: 33.33,
      goodThroughDate: "12/31/2099",
    });
    await expect(
      t.withIdentity({ subject: fixture.adminUserId }).query(
        api.payoffs.getPayoffStatement,
        { loanId: fixture.loanId, goodThroughDate: "01/01/2100" }
      )
    ).rejects.toMatchObject({
      data: {
        code: "GOOD_THROUGH_DATE_TOO_LATE",
        publicMessage: "Good-through date cannot be after 12/31/2099.",
      },
    });

    await t.run(async (ctx) => {
      await ctx.db.patch(fixture.loanId, { drawFundsUsed: 10_000 });
    });
    const adminBlocked = await t
      .withIdentity({ subject: fixture.adminUserId })
      .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId });
    const borrowerBlocked = await t
      .withIdentity({ subject: fixture.borrowerUserId })
      .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId });

    expect(adminBlocked).toMatchObject({
      state: "blocked",
      reasons: [{ code: "FUNDING_LEDGER_MISMATCH" }],
    });
    expect(borrowerBlocked).toMatchObject({
      state: "blocked",
      reasons: [{ code: "LENDER_REVIEW_REQUIRED" }],
    });

    await expect(
      t
        .withIdentity({ subject: fixture.otherUserId })
        .query(api.payoffs.getPayoffStatement, args)
    ).rejects.toThrow("Not your loan");
    await expect(
      t
        .withIdentity({ subject: fixture.investorUserId })
        .query(api.payoffs.getPayoffStatement, args)
    ).rejects.toThrow("Requires one of: admin, borrower");
    await expect(
      t
        .withIdentity({ subject: fixture.otherUserId })
        .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId })
    ).rejects.toThrow("Not your loan");
    await expect(
      t
        .withIdentity({ subject: fixture.investorUserId })
        .query(api.payoffs.getPayoffReadiness, { loanId: fixture.loanId })
    ).rejects.toThrow("Requires one of: admin, borrower");
  });
});
