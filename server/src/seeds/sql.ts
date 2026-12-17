import type { TrackSeed, SeedItem } from './types.js';

const B = (...titles: string[]): SeedItem[] => titles.map((title) => ({ title, difficulty: 'basic' }));
const C = (...titles: string[]): SeedItem[] => titles.map((title) => ({ title, difficulty: 'core' }));

export const sql: TrackSeed = {
  track: {
    key: 'sql-50',
    name: "SQL — Striver's SQL Sheet",
    subtitle: "Striver's SQL Sheet · 91 problems",
    kind: 'sql',
    group: 'Core Sheets',
    icon: 'Database',
    accent: 'text-sky-400',
    order: 2,
    sourceUrl: 'https://takeuforward.org/practice/sql',
    description:
      'Hands-on SQL practice from filtering and joins through aggregation, window functions and set logic — the query patterns asked in placement and interview rounds.',
  },
  itemKind: 'problem',
  topics: [
    {
      name: 'Filtering & Sorting',
      items: [
        ...B(
          'Big Countries',
          'Recyclable and Low Fat Products',
          'Find Customer Referee',
          'Article Views I',
          'Invalid Tweets',
          'Not Boring Movies',
          'Calculate Special Bonus',
          'Patients With a Condition',
          'Fix Names in a Table',
          'Swap Salary',
          'Find Customers With Positive Revenue this Year',
        ),
        ...C('Find Users With Valid E-Mails', 'Delete Duplicate Emails', 'Employees Whose Manager Left the Company'),
      ],
    },
    {
      name: 'Joins & Relationships',
      items: [
        ...B(
          'Match Employees With Their Salaries',
          'Warmer Days',
          'Employees Earning More Than Their Manager',
          'Combine Two Tables',
          'Customers Who Never Order',
          'Replace Employee ID With The Unique Identifier',
          'Product Sales Analysis I',
          'Customer Who Visited but Did Not Make Any Transactions',
          'Employee Bonus',
          'Sales Person',
          'Top Travellers',
        ),
        ...C('Average Time of Process per Machine', 'Students and Examinations', 'Managers with at Least 5 Direct Reports', 'Confirmation Rate'),
      ],
    },
    {
      name: 'Aggregation & Grouping',
      items: [
        ...B(
          'Email Duplicates',
          'Query Quality Analysis',
          'Highest Order Placing Customer',
          'Classes More Than 5 Students',
          'Number of Unique Subjects Taught by Each Teacher',
          'Find Followers Count',
          'Biggest Single Number',
          'Project Employees I',
          'Percentage of Users Attended a Contest',
          'Average Selling Price',
          'User Activity for the Past 30 Days I',
          'Daily Leads and Partners',
          'Group Sold Products By The Date',
          'Actors and Directors Who Cooperated At Least Three Times',
          'Find Total Time Spent by Each Employee',
        ),
        ...C('Monthly Transactions I'),
      ],
    },
    {
      name: 'Group Windows & Subqueries',
      items: [
        ...B('Second Highest Salary'),
        ...C(
          'Nth Highest Salary',
          'Department Highest Salary',
          'Immediate Food Delivery II',
          'Game Play Analysis IV',
          'Product Price at a Given Date',
          'Product Sales Analysis III',
          'Last Person to Fit in the Bus',
          'Restaurant Growth',
          'Friend Requests II: Who Has the Most Friends',
          'Investments in 2016',
          'Trips and Users',
        ),
      ],
    },
    {
      name: 'Window Functions',
      items: [
        ...B('Top Grade per Student', 'Rank Scores', 'Game Play Analysis III'),
        ...C(
          'Department Top Three Salaries',
          'Consecutive Numbers',
          'Exchange Seats',
          'Human Traffic of Stadium',
          'Find the Start and End Number of Continuous Ranges',
          'Running Total for Different Genders',
          'Median Employee Salary',
          'Find Cumulative Salary of an Employee',
          'Report Contiguous Dates',
          'Consecutive Available Seats',
        ),
      ],
    },
    {
      name: 'Set Operations & Merging',
      items: [
        ...B('Combine Active and Archived Users', 'Employees With Missing Information', 'Rearrange Products Table'),
        ...C('Count Salary Categories', 'Movie Rating', 'Primary Department for Each Employee', 'Tree Node', "Product's Price for Each Store", 'Find the Missing IDs'),
      ],
    },
    {
      name: 'Subqueries & Set Logic',
      items: [
        ...B('All-Product Buyers', 'Sales Analysis III', 'Students With Invalid Departments', 'Unpopular Books'),
        ...C(
          'Customers Who Bought Products A and B but Not C',
          'Find the Quiet Students in All Exams',
          'Countries You Can Safely Invest In',
          'Market Analysis I',
          'Active Businesses',
          'Second Degree Follower',
          'Get the Second Most Recent Activity',
          'Shortest Distance in a Line',
        ),
      ],
    },
  ],
};
