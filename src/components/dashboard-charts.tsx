"use client";

import React from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function MarketValuationChart({
  data,
}: {
  data: Array<{
    name: string;
    inrValue: number;
    usdInInrValue: number;
    pnlInr: number;
  }>;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Participant Valuation Breakdown (Consolidated INR Eq.)</CardTitle>
        <CardDescription>
          Comparison of Indian (INR) vs. US (converted to INR for reporting) portfolio values per member
        </CardDescription>
      </CardHeader>
      <CardContent className="h-72">
        {data.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            No participant data available.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 16, left: 8, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
              <YAxis tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "hsl(var(--card))",
                  borderColor: "hsl(var(--border))",
                  fontSize: "12px",
                  borderRadius: "6px",
                }}
              />
              <Legend wrapperStyle={{ fontSize: "11px" }} />
              <Bar dataKey="inrValue" name="India Portfolio (INR)" fill="#f59e0b" radius={[3, 3, 0, 0]} />
              <Bar
                dataKey="usdInInrValue"
                name="US Portfolio (INR Eq.)"
                fill="#0ea5e9"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
