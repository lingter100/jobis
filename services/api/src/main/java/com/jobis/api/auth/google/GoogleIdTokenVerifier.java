package com.jobis.api.auth.google;

public interface GoogleIdTokenVerifier {

  GoogleIdentity verify(String credential);
}
