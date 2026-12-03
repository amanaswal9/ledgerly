// Calculators about money growing, or shrinking, over time.
import { useState } from "react";
import {
  compoundInterest,
  inflation,
  savingsFutureValue,
  simpleInterest,
  sipFutureValue,
} from "@/lib/calculators";
import type { GrowthResult, PaymentTiming } from "@/lib/calculators";
import { SelectField } from "@/components/ui/field";
import { CalculatorLayout, NumberField, useInputs } from "./calculator-parts";
import type { CalculatorProps, MoneyFormatter, ResultLine } from "./calculator-parts";

// The three lines every growth calculator reports.
function growthLines(result: GrowthResult, money: MoneyFormatter, investedLabel: string): ResultLine[] {
  return [
    { label: "Value at the end", value: money(result.futureValue), strong: true },
    { label: investedLabel, value: money(result.invested) },
    { label: "Growth earned", value: money(result.gain) },
  ];
}

export function SipCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ monthly: 5000, rate: 12, years: 10 });
  const [timing, setTiming] = useState<PaymentTiming>("end");
  const result = complete ? sipFutureValue(values.monthly, values.rate, values.years, timing) : null;

  return (
    <CalculatorLayout
      title="SIP calculator"
      summary="What a fixed monthly investment could grow to at a steady rate of return."
      inputs={
        <>
          <NumberField label="Monthly investment" {...bind("monthly")} />
          <NumberField label="Expected return (% a year)" {...bind("rate")} />
          <NumberField label="Years" {...bind("years")} />
          <SelectField
            label="Instalment paid"
            value={timing}
            onChange={(event) => setTiming(event.target.value as PaymentTiming)}
          >
            <option value="end">At the end of each month</option>
            <option value="start">At the start of each month</option>
          </SelectField>
        </>
      }
      results={result && growthLines(result, money, "Total invested")}
      formula={
        "r = yearly return / 12, n = years x 12\n" +
        "End of month: FV = P x ((1 + r)^n - 1) / r\n" +
        "Start of month: FV = P x ((1 + r)^n - 1) / r x (1 + r)"
      }
      assumptions={[
        "The return is the same every month. Real markets rise and fall.",
        "The yearly return is divided by 12 to get the monthly rate.",
        "No fees, exit loads or taxes are taken off.",
      ]}
    />
  );
}

export function CompoundInterestCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ principal: 100000, rate: 10, years: 3 });
  const [timesPerYear, setTimesPerYear] = useState(1);
  const result = complete
    ? compoundInterest(values.principal, values.rate, values.years, timesPerYear)
    : null;

  return (
    <CalculatorLayout
      title="Compound interest calculator"
      summary="Growth of a single sum when the interest earned is added back and earns interest too."
      inputs={
        <>
          <NumberField label="Principal" {...bind("principal")} />
          <NumberField label="Interest rate (% a year)" {...bind("rate")} />
          <NumberField label="Years" {...bind("years")} />
          <SelectField
            label="Interest added"
            value={timesPerYear}
            onChange={(event) => setTimesPerYear(Number(event.target.value))}
          >
            <option value={1}>Once a year</option>
            <option value={2}>Every six months</option>
            <option value={4}>Every quarter</option>
            <option value={12}>Every month</option>
            <option value={365}>Every day</option>
          </SelectField>
        </>
      }
      results={result && growthLines(result, money, "Principal")}
      formula={"A = P x (1 + r / m)^(m x t)\nm = times interest is added each year, t = years"}
      assumptions={[
        "The rate stays fixed for the whole period.",
        "Nothing is added or withdrawn along the way.",
        "Tax on the interest is not deducted.",
      ]}
    />
  );
}

export function SimpleInterestCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ principal: 50000, rate: 8, years: 3 });
  const result = complete ? simpleInterest(values.principal, values.rate, values.years) : null;

  return (
    <CalculatorLayout
      title="Simple interest calculator"
      summary="Interest charged on the original sum only, as on many short personal loans."
      inputs={
        <>
          <NumberField label="Principal" {...bind("principal")} />
          <NumberField label="Interest rate (% a year)" {...bind("rate")} />
          <NumberField label="Years" {...bind("years")} />
        </>
      }
      results={
        result && [
          { label: "Total at the end", value: money(result.futureValue), strong: true },
          { label: "Principal", value: money(result.invested) },
          { label: "Interest", value: money(result.gain) },
        ]
      }
      formula={"I = P x r x t / 100\nTotal = P + I"}
      assumptions={[
        "Interest is never added to the principal.",
        "Part years count in proportion, so 1.5 means eighteen months.",
      ]}
    />
  );
}

export function SavingsCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ lumpSum: 10000, monthly: 1000, rate: 6, years: 5 });
  const result = complete
    ? savingsFutureValue(values.lumpSum, values.monthly, values.rate, values.years)
    : null;

  return (
    <CalculatorLayout
      title="Savings calculator"
      summary="Where a starting balance plus a regular monthly deposit ends up."
      inputs={
        <>
          <NumberField label="Starting balance" {...bind("lumpSum")} />
          <NumberField label="Monthly deposit" {...bind("monthly")} />
          <NumberField label="Interest rate (% a year)" {...bind("rate")} />
          <NumberField label="Years" {...bind("years")} />
        </>
      }
      results={result && growthLines(result, money, "Total deposited")}
      formula={"r = yearly rate / 12, n = years x 12\nFV = L x (1 + r)^n + D x ((1 + r)^n - 1) / r"}
      assumptions={[
        "Interest is added once a month.",
        "Each deposit is made at the end of its month.",
        "The rate does not change and no tax is deducted.",
      ]}
    />
  );
}

export function InflationCalculator({ money }: CalculatorProps) {
  const { values, complete, bind } = useInputs({ amount: 100000, rate: 6, years: 10 });
  const result = complete ? inflation(values.amount, values.rate, values.years) : null;

  return (
    <CalculatorLayout
      title="Inflation calculator"
      summary="How rising prices change what an amount of money is worth."
      inputs={
        <>
          <NumberField label="Amount today" {...bind("amount")} />
          <NumberField label="Inflation (% a year)" {...bind("rate")} />
          <NumberField label="Years" {...bind("years")} />
        </>
      }
      results={
        result && [
          { label: "Cost of the same goods later", value: money(result.futureCost), strong: true },
          { label: "Buying power of the amount later", value: money(result.realValue) },
        ]
      }
      formula={"Future cost = amount x (1 + i)^t\nBuying power = amount / (1 + i)^t"}
      assumptions={[
        "Prices rise by the same percentage every year.",
        "Your own costs may rise faster or slower than the general rate.",
      ]}
    />
  );
}
