import type { TrackSeed, SeedItem } from './types.js';

const b = (title: string): SeedItem => ({ title, difficulty: 'basic' });
const c = (title: string): SeedItem => ({ title, difficulty: 'core' });
const p = (title: string): SeedItem => ({ title, difficulty: 'pro' });

export const oops: TrackSeed = {
  track: {
    key: 'oops',
    name: 'OOPS Interview Prep',
    subtitle: 'Interview question bank · 51 questions',
    kind: 'theory',
    group: 'CS Fundamentals',
    icon: 'Boxes',
    accent: 'text-amber-400',
    order: 4,
    sourceUrl: null,
    description:
      'Commonly asked object-oriented programming interview questions: classes, the four pillars, constructors, access control, interfaces, polymorphism and SOLID.',
  },
  itemKind: 'theory-question',
  topics: [
    {
      name: 'Classes & Objects',
      items: [
        b('What is OOP and how does it differ from procedural programming?'),
        b('What is a class and what is an object?'),
        b('Does a class occupy memory before it is instantiated?'),
        c("What is the 'this' pointer / keyword?"),
        c('What is the size of an empty class in C++ and why?'),
        p('What is a friend function / friend class and does it violate encapsulation?'),
      ],
    },
    {
      name: 'Four Pillars (Encapsulation, Abstraction, Inheritance, Polymorphism)',
      items: [
        b('What are the four pillars of OOP?'),
        b('Encapsulation vs abstraction with a real example'),
        b('What is inheritance? Explain its types'),
        b('What is polymorphism?'),
        c('Compile-time vs run-time polymorphism'),
        c('How does data hiding differ from encapsulation?'),
        c('What is multiple inheritance and why does Java not support it with classes?'),
        p('Diamond problem and virtual inheritance'),
      ],
    },
    {
      name: 'Constructors & Destructors',
      items: [
        b('What is a constructor? Explain the types of constructors'),
        b('What is a destructor and when is it called?'),
        c('What is a copy constructor and when is it invoked?'),
        c('Constructor chaining and the order of constructor/destructor calls in inheritance'),
        c('Can a constructor be private? Give a use case (Singleton)'),
        p("Why can't constructors be virtual in C++?"),
        p('Why should a base class destructor be virtual?'),
      ],
    },
    {
      name: 'Access Modifiers & Static',
      items: [
        b('What are access modifiers (public, private, protected, default)?'),
        b('What is a static variable and a static method?'),
        b('Protected vs private members in inheritance'),
        c('Can a static method be overridden?'),
        c('What does the final keyword (Java) / const (C++) mean for variables, methods and classes?'),
        p('What is a static block and in what order does static initialization happen?'),
      ],
    },
    {
      name: 'Interfaces & Abstract Classes',
      items: [
        b('What is an abstract class?'),
        b('What is an interface?'),
        c('Interface vs abstract class — when to use which?'),
        c('What is a pure virtual function?'),
        c('Can an abstract class have a constructor?'),
        p('What are default methods in Java interfaces and why were they added?'),
      ],
    },
    {
      name: 'Overloading vs Overriding',
      items: [
        b('Method overriding vs overloading'),
        b('What is operator overloading?'),
        c('Can we overload a method by changing only its return type?'),
        c('What is a virtual function and how does dynamic dispatch work?'),
        c('What is method hiding?'),
        p('How do the vtable and vptr work in C++?'),
      ],
    },
    {
      name: 'SOLID Principles',
      items: [
        b('Explain SOLID principles briefly'),
        c('What is the Single Responsibility Principle?'),
        c('Explain the Open/Closed Principle with an example'),
        c('What is the Liskov Substitution Principle? Give an example of a violation'),
        c('What is the Interface Segregation Principle?'),
        p('Dependency Inversion Principle vs Dependency Injection'),
      ],
    },
    {
      name: 'Misc (composition, coupling, shallow/deep copy)',
      items: [
        b('is-a vs has-a relationship'),
        b('Composition vs aggregation vs association'),
        b('What is an exception and how is exception handling done in OOP?'),
        c('Tight coupling vs loose coupling; what is cohesion?'),
        c('Shallow copy vs deep copy'),
        p('What are design patterns? Explain Singleton and Factory'),
      ],
    },
  ],
};
