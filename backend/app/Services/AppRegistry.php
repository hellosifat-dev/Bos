<?php

namespace App\Services;

use App\Models\Business;
use Illuminate\Support\Collection;

/**
 * Which apps exist (config/bos_apps.php) and which are switched on for a business.
 *
 * `businesses.modules_enabled` holds the owner's own choice of apps (marked
 * with "_set"). Without one, a business gets the defaults of its types.
 */
class AppRegistry
{
    public function apps(): array
    {
        return config('bos_apps.apps', []);
    }

    public function types(): array
    {
        return config('bos_apps.types', []);
    }

    public function typeKeys(): array
    {
        return array_keys($this->types());
    }

    /** App keys switched on by default for the given business types. */
    public function defaultsFor(array $types): array
    {
        return collect($this->apps())
            ->filter(fn ($app) => count(array_intersect($app['types'] ?? [], $types)) > 0)
            ->keys()->values()->all();
    }

    /** The business types of a business (multi-select, falling back to the single legacy type). */
    public function typesOf(Business $business): array
    {
        $types = $business->business_types ?: array_filter([$business->business_type]);
        return array_values($types ?: ['other']);
    }

    /** Enabled app keys for a business. */
    public function enabled(Business $business): array
    {
        $known = array_keys($this->apps());
        $list = $business->modules_enabled;

        // Until the owner picks apps by hand (the list then starts with "_set"),
        // the apps follow the business types, so new apps appear on their own.
        if (!is_array($list) || !in_array('_set', $list, true)) {
            return $this->defaultsFor($this->typesOf($business));
        }

        return array_values(array_intersect($known, $list));
    }

    /** Store the enabled apps for a business. */
    public function setEnabled(Business $business, array $apps): void
    {
        $known = array_keys($this->apps());
        $business->modules_enabled = array_values(array_merge(['_set'], array_intersect($known, $apps)));
        $business->save();
    }

    /** Switch on the default apps of business types that were just added. */
    public function enableForNewTypes(Business $business, array $oldTypes, array $newTypes): void
    {
        // Without a hand-picked list the apps already follow the types.
        $added = array_diff($newTypes, $oldTypes);
        if (!$added || !in_array('_set', (array) $business->modules_enabled, true)) {
            return;
        }
        $this->setEnabled($business, array_unique(array_merge($this->enabled($business), $this->defaultsFor($added))));
    }

    public function isEnabled(Business $business, string $app): bool
    {
        return in_array($app, $this->enabled($business), true);
    }

    /** The app that owns a permission module, or null for core and unowned modules. */
    public function appForModule(string $module): ?string
    {
        if (in_array($module, config('bos_apps.core_modules', []), true)) {
            return null;
        }
        foreach ($this->apps() as $key => $app) {
            if (in_array($module, $app['modules'] ?? [], true)) {
                return $key;
            }
        }
        return null;
    }

    /** Is the permission module usable in this business (core, unowned, or its app is on)? */
    public function moduleEnabled(Business $business, string $module): bool
    {
        $app = $this->appForModule($module);
        return $app === null || $this->isEnabled($business, $app);
    }

    /** Drop permission slugs ("module.action") whose app is switched off. */
    public function filterPermissions(Business $business, Collection $slugs): Collection
    {
        $enabled = $this->enabled($business);
        return $slugs->filter(function ($slug) use ($enabled) {
            $app = $this->appForModule(explode('.', (string) $slug)[0]);
            return $app === null || in_array($app, $enabled, true);
        })->values();
    }

    /** Apps with their state, for the app launcher and the settings page. */
    public function describe(Business $business): array
    {
        $enabled = $this->enabled($business);
        $defaults = $this->defaultsFor($this->typesOf($business));

        return collect($this->apps())->map(fn ($app, $key) => [
            'key'         => $key,
            'label'       => $app['label'],
            'group'       => $app['group'],
            'icon'        => $app['icon'],
            'href'        => $app['href'],
            'description' => $app['description'],
            'modules'     => $app['modules'],
            'enabled'     => in_array($key, $enabled, true),
            'suggested'   => in_array($key, $defaults, true),
        ])->values()->all();
    }
}
