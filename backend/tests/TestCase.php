<?php

namespace Tests;

use Illuminate\Foundation\Testing\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    /**
     * Guards cache the resolved user between requests inside one test; reset so each
     * simulated HTTP request authenticates from its own bearer token.
     */
    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();
        $this->app->forgetInstance('current_business');
        $this->app->forgetInstance('current_tenant');

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    /**
     * The newest one-time code mailed to an address. Codes are stored hashed,
     * so tests read them from the message, the same way a person would.
     */
    protected function latestOtp(string $email): ?string
    {
        $messages = $this->app['mailer']->getSymfonyTransport()->messages();

        foreach ($messages->reverse() as $sent) {
            $message = $sent->getOriginalMessage();
            $to = array_map(fn ($a) => $a->getAddress(), $message->getTo());
            if (in_array($email, $to, true) && preg_match('/\b(\d{6})\b/', (string) $message->getTextBody(), $m)) {
                return $m[1];
            }
        }

        return null;
    }
}
